//! Velo's local decision model (tools/velo-decider), run as a child process that
//! speaks JSON lines over stdin/stdout. Started on first use; it exits by itself
//! when idle, and the next request starts it again.

use serde_json::Value;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

struct Running {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

#[derive(Default)]
pub struct Decider(Mutex<Option<Running>>);

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".velo/decider")
}

fn paths() -> (PathBuf, PathBuf) {
    let dir = home();
    (dir.join("venv/bin/python"), dir.join("server.py"))
}

fn spawn() -> Result<Running, String> {
    let (python, script) = paths();
    if !python.is_file() || !script.is_file() {
        return Err("Decision model is not installed (run tools/velo-decider/setup.sh)".into());
    }
    let mut child = Command::new(python)
        .arg(script)
        .current_dir(home())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Failed to start the decision model: {e}"))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = BufReader::new(child.stdout.take().ok_or("no stdout")?);
    Ok(Running { child, stdin, stdout, next_id: 1 })
}

async fn exchange(running: &mut Running, mut request: Value) -> Result<Value, String> {
    let id = running.next_id;
    running.next_id += 1;
    request["id"] = Value::from(id);
    let line = format!("{request}\n");
    running.stdin.write_all(line.as_bytes()).await.map_err(|e| e.to_string())?;
    running.stdin.flush().await.map_err(|e| e.to_string())?;
    loop {
        let mut reply = String::new();
        // Loading the model takes a while the first time; a batch of mail takes seconds.
        let read = tokio::time::timeout(Duration::from_secs(300), running.stdout.read_line(&mut reply))
            .await
            .map_err(|_| "Decision model timed out".to_string())?
            .map_err(|e| e.to_string())?;
        if read == 0 {
            return Err("Decision model exited".into());
        }
        let value: Value = serde_json::from_str(reply.trim()).map_err(|e| format!("Bad reply: {e}"))?;
        if value.get("id").and_then(Value::as_u64) == Some(id) {
            return Ok(value);
        }
    }
}

/// Sends one request (`{"op": "decide", ...}`) and returns the model's reply.
#[tauri::command]
pub async fn decider_call(state: tauri::State<'_, Decider>, request: Value) -> Result<Value, String> {
    let mut slot = state.0.lock().await;
    for attempt in 0..2 {
        let alive = match slot.as_mut() {
            Some(r) => matches!(r.child.try_wait(), Ok(None)),
            None => false,
        };
        if !alive {
            *slot = Some(spawn()?);
        }
        match exchange(slot.as_mut().unwrap(), request.clone()).await {
            Ok(v) => return Ok(v),
            // The process may have exited for being idle between the check and the write.
            Err(e) if attempt == 0 && (e.contains("exited") || e.contains("Broken pipe")) => {
                *slot = None;
            }
            Err(e) => {
                *slot = None;
                return Err(e);
            }
        }
    }
    Err("Decision model unavailable".into())
}

#[tauri::command]
pub fn decider_installed() -> bool {
    let (python, script) = paths();
    python.is_file() && script.is_file()
}
