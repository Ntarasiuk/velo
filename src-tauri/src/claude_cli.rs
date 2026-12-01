use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

/// GUI apps don't inherit the shell PATH, so probe the usual install locations.
fn find_claude_binary() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    let candidates = [
        format!("{home}/.local/bin/claude"),
        format!("{home}/.claude/local/claude"),
        "/opt/homebrew/bin/claude".to_string(),
        "/usr/local/bin/claude".to_string(),
    ];
    for c in candidates {
        let p = PathBuf::from(&c);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from("claude")
}

/// Runs a single completion through the local Claude Code CLI, which
/// authenticates with the user's Claude subscription. Tools, MCP servers,
/// user settings and session persistence are all disabled: email content is
/// untrusted and must only ever be treated as text.
#[tauri::command]
pub async fn claude_cli_complete(
    system_prompt: String,
    user_content: String,
    model: String,
) -> Result<String, String> {
    let mut child = Command::new(find_claude_binary())
        .args([
            "-p",
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--disable-slash-commands",
            "--no-session-persistence",
            "--output-format",
            "text",
            "--model",
            &model,
            "--system-prompt",
            &system_prompt,
        ])
        .current_dir(std::env::temp_dir())
        // Force subscription auth rather than a stray API key.
        .env_remove("ANTHROPIC_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Failed to launch Claude Code CLI: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(user_content.as_bytes())
            .await
            .map_err(|e| format!("Failed to write prompt: {e}"))?;
    }

    let output = tokio::time::timeout(Duration::from_secs(120), child.wait_with_output())
        .await
        .map_err(|_| "Claude Code CLI timed out".to_string())?
        .map_err(|e| format!("Claude Code CLI failed: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = if stderr.is_empty() { stdout } else { stderr };
        return Err(format!("Claude Code CLI error: {detail}"));
    }
    Ok(stdout)
}
