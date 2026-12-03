//! Local control endpoint for an AI agent (the Velo MCP server).
//!
//! Listens on 127.0.0.1 only. Each request carries a bearer token that is
//! written, owner-readable only, next to the database. A command is forwarded
//! to the main window, which runs it with the app's own services and answers
//! through `agent_bridge_respond`.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

const PORTS: [u16; 5] = [17310, 17311, 17312, 17313, 17314];
const MAX_BODY: usize = 1024 * 1024;
const COMMAND_TIMEOUT: Duration = Duration::from_secs(900);

#[derive(Default)]
pub struct Pending(Mutex<HashMap<u64, oneshot::Sender<Value>>>);

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

#[tauri::command]
pub fn agent_bridge_respond(state: tauri::State<'_, Arc<Pending>>, id: u64, result: Value) {
    if let Some(tx) = state.0.lock().unwrap().remove(&id) {
        let _ = tx.send(result);
    }
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            if f.read_exact(&mut bytes).is_ok() {
                return bytes.iter().map(|b| format!("{:02x}", b)).collect();
            }
        }
    }
    // No OS source available: mix per-process hasher seeds, which std draws from the OS.
    use std::hash::{BuildHasher, Hasher};
    for chunk in bytes.chunks_mut(8) {
        let v = std::collections::hash_map::RandomState::new().build_hasher().finish();
        chunk.copy_from_slice(&v.to_le_bytes()[..chunk.len()]);
    }
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn write_connection_file(app: &AppHandle, port: u16, token: &str) -> std::io::Result<()> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("agent-bridge.json");
    let body = json!({ "port": port, "token": token }).to_string();
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let _ = std::fs::remove_file(&path);
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)?;
        f.write_all(body.as_bytes())?;
    }
    #[cfg(not(unix))]
    std::fs::write(&path, body)?;
    Ok(())
}

pub fn start(app: AppHandle) {
    let pending = Arc::new(Pending::default());
    app.manage(pending.clone());

    tauri::async_runtime::spawn(async move {
        let mut bound = None;
        for port in PORTS {
            if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)).await {
                bound = Some((listener, port));
                break;
            }
        }
        let Some((listener, port)) = bound else {
            log::warn!("Agent bridge: no free port, not started");
            return;
        };
        let token = random_token();
        if let Err(e) = write_connection_file(&app, port, &token) {
            log::warn!("Agent bridge: could not write connection file: {}", e);
            return;
        }
        log::info!("Agent bridge listening on 127.0.0.1:{}", port);

        loop {
            let Ok((stream, _)) = listener.accept().await else { continue };
            let app = app.clone();
            let pending = pending.clone();
            let token = token.clone();
            tauri::async_runtime::spawn(async move {
                let _ = handle(stream, app, pending, token).await;
            });
        }
    });
}

async fn respond(stream: &mut TcpStream, status: &str, body: &Value) -> std::io::Result<()> {
    let body = body.to_string();
    let head = format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        status,
        body.len()
    );
    stream.write_all(head.as_bytes()).await?;
    stream.write_all(body.as_bytes()).await?;
    stream.shutdown().await
}

async fn handle(
    mut stream: TcpStream,
    app: AppHandle,
    pending: Arc<Pending>,
    token: String,
) -> std::io::Result<()> {
    let mut buf: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if buf.len() > 16 * 1024 {
            return respond(&mut stream, "431 Request Header Fields Too Large", &json!({"error": "headers too large"})).await;
        }
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&chunk[..n]);
    };

    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut content_length = 0usize;
    let mut authorized = false;
    let mut from_browser = false;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else { continue };
        let value = value.trim();
        match name.trim().to_ascii_lowercase().as_str() {
            "content-length" => content_length = value.parse().unwrap_or(0),
            "authorization" => authorized = value == format!("Bearer {}", token),
            // A web page must never drive the mailbox, token or not.
            "origin" => from_browser = true,
            _ => {}
        }
    }

    if !request_line.starts_with("POST /command ") {
        return respond(&mut stream, "404 Not Found", &json!({"error": "not found"})).await;
    }
    if !authorized || from_browser {
        return respond(&mut stream, "401 Unauthorized", &json!({"error": "unauthorized"})).await;
    }
    if content_length > MAX_BODY {
        return respond(&mut stream, "413 Payload Too Large", &json!({"error": "body too large"})).await;
    }

    let mut body = buf[header_end..].to_vec();
    while body.len() < content_length {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    let Ok(request) = serde_json::from_slice::<Value>(&body) else {
        return respond(&mut stream, "400 Bad Request", &json!({"error": "invalid JSON"})).await;
    };

    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    pending.0.lock().unwrap().insert(id, tx);

    let payload = json!({
        "id": id,
        "tool": request.get("tool").cloned().unwrap_or(Value::Null),
        "args": request.get("args").cloned().unwrap_or_else(|| json!({})),
    });
    if app.emit_to("main", "agent-command", payload).is_err() {
        pending.0.lock().unwrap().remove(&id);
        return respond(&mut stream, "503 Service Unavailable", &json!({"error": "main window unavailable"})).await;
    }

    match tokio::time::timeout(COMMAND_TIMEOUT, rx).await {
        Ok(Ok(result)) => respond(&mut stream, "200 OK", &result).await,
        _ => {
            pending.0.lock().unwrap().remove(&id);
            respond(&mut stream, "504 Gateway Timeout", &json!({"error": "the app did not answer in time"})).await
        }
    }
}
