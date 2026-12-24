//! The stdio bridge for clients that start MCP servers as a process: reads
//! JSON-RPC messages, one per line, from stdin, POSTs each to the running
//! running plugin's local server and writes the answers to stdout. It holds
//! no state and no vehicle access of its own.
//!
//! `agent-mcp --stdio [--data <folder>]`: the folder is the plugin's data
//! folder, where the running plugin writes `server.json`. Without
//! `--data`, the folder two levels above this program (MavCraft's plugin
//! page offers a copy of the program in `<data>/bin/`, so its path stays
//! the same across updates).

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use crate::http::ServerInfo;
use crate::INFO_FILE;

/// The data folder from the arguments, else from where this program is.
pub fn data_dir(args: &[String]) -> Option<PathBuf> {
    if let Some(i) = args.iter().position(|a| a == "--data") {
        return args.get(i + 1).map(PathBuf::from);
    }
    if let Some(d) = args.iter().find_map(|a| a.strip_prefix("--data=")) {
        return Some(PathBuf::from(d));
    }
    let exe = std::env::current_exe().ok()?;
    Some(exe.parent()?.parent()?.to_path_buf())
}

/// `agent-mcp --stdio`: the bridge until stdin closes; the exit code.
pub fn main(args: &[String]) -> i32 {
    let Some(dir) = data_dir(args) else {
        eprintln!("agent-mcp: --stdio needs --data <the plugin's data folder>");
        return 2;
    };
    match run(&dir.join(INFO_FILE)) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("agent-mcp: {e}");
            1
        }
    }
}

/// Read the server's port and token from the file the running plugin
/// writes.
pub fn load_info(path: &Path) -> Result<ServerInfo, String> {
    let text = std::fs::read_to_string(path).map_err(|_| {
        "MavCraft isn't running, or the Agent MCP plugin is off (Plugins in MavCraft)".to_string()
    })?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

/// POST one message; the server's answer (None for 202).
pub fn post(info: &ServerInfo, msg: &str) -> Result<Option<String>, String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], info.port));
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| format!("can't reach the Agent MCP in MavCraft: {e}"))?;
    s.set_read_timeout(Some(Duration::from_secs(150))).ok();
    let req = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nAccept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        info.port,
        info.token,
        msg.len(),
        msg
    );
    s.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut r = BufReader::new(s);
    let mut status = String::new();
    r.read_line(&mut status).map_err(|e| e.to_string())?;
    let code: u16 = status
        .split(' ')
        .nth(1)
        .and_then(|c| c.parse().ok())
        .unwrap_or(0);
    let mut len = 0usize;
    loop {
        let mut l = String::new();
        if r.read_line(&mut l).map_err(|e| e.to_string())? == 0 || l == "\r\n" {
            break;
        }
        if let Some((k, v)) = l.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            }
        }
    }
    let mut body = vec![0; len.min(16 << 20)];
    r.read_exact(&mut body).map_err(|e| e.to_string())?;
    let body = String::from_utf8_lossy(&body).to_string();
    match code {
        200 => Ok(Some(body)),
        202 => Ok(None),
        400 if !body.is_empty() && body.starts_with('{') => Ok(Some(body)),
        401 => {
            Err("the Agent MCP refused the token: it was renewed. Restart this MCP server.".into())
        }
        c => Err(format!("MavCraft answered {c}: {body}")),
    }
}

/// Run the bridge until stdin closes. `info_path` is the plugin's
/// server.json; it is read again for every message, so MavCraft can start
/// after the client.
///
/// Each message is forwarded on its own thread, so a long `job_status`
/// poll never holds back a `job_abort` sent after it; answers are written
/// whole, one per line, as they come (JSON-RPC matches them by id).
pub fn run(info_path: &Path) -> std::io::Result<()> {
    run_with(info_path, std::io::stdin().lock(), std::io::stdout())
}

/// [`run`] over any input and output (tests).
pub fn run_with<R: BufRead, W: Write + Send + 'static>(
    info_path: &Path,
    input: R,
    output: W,
) -> std::io::Result<()> {
    let out = Arc::new(Mutex::new(output));
    let mut workers: Vec<std::thread::JoinHandle<()>> = Vec::new();
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        workers.retain(|w| !w.is_finished());
        // Bounded: a client flooding requests waits here instead of
        // starting threads without end.
        while workers.len() >= MAX_IN_FLIGHT {
            std::thread::sleep(Duration::from_millis(5));
            workers.retain(|w| !w.is_finished());
        }
        let out = out.clone();
        let path = info_path.to_path_buf();
        workers.push(std::thread::spawn(move || {
            let id = serde_json::from_str::<Value>(&line)
                .ok()
                .and_then(|v| v.get("id").cloned());
            let answer = load_info(&path).and_then(|i| post(&i, &line));
            let text = match answer {
                Ok(Some(body)) => body,
                Ok(None) => return,
                Err(e) => match id {
                    // A request gets an error; a notification gets nothing.
                    Some(id) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": e } })
                        .to_string(),
                    None => return,
                },
            };
            let mut o = out.lock().unwrap();
            let _ = writeln!(o, "{}", text.trim());
            let _ = o.flush();
        }));
    }
    for w in workers {
        let _ = w.join();
    }
    Ok(())
}

/// Messages forwarded at once, at most.
const MAX_IN_FLIGHT: usize = 8;
