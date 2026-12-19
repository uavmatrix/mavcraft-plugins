//! The plugin's program, as MavCraft runs it: says hello, serves MCP on
//! 127.0.0.1 at the port from its settings, writes `server.json` (port and
//! token) to its data folder for the stdio bridge, shows how to connect on
//! its page (`status.set`) and follows MavCraft's events until `shutdown`.

use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;
use std::sync::Arc;

use mavcraft_plugins::native_api::{event, Client, CopyItem, Event, StatusInfo, DATA_ENV};
use serde_json::{json, Map, Value};

use crate::host::{ClientHost, Host, Jobs};
use crate::http::{HttpServer, ServerInfo};
use crate::server::McpServer;
use crate::{new_token, valid_token, INFO_FILE, NEEDS_REVISION};

/// The port when the pilot hasn't set one (the same as before the move).
pub const DEFAULT_PORT: u16 = 8749;

/// Exit codes.
pub const EXIT_OK: i32 = 0;
pub const EXIT_NO_HOST: i32 = 1;
pub const EXIT_OLD_HOST: i32 = 3;
pub const EXIT_NO_DATA: i32 = 4;

/// Run as MavCraft's plugin program over stdin and stdout.
pub fn run() -> i32 {
    let (client, events) = Client::stdio();
    run_with(client, events)
}

/// [`run`] over any client (tests).
pub fn run_with(client: Arc<Client>, events: Receiver<Event>) -> i32 {
    let hello = match client.hello() {
        Ok(h) => h,
        Err(e) => {
            eprintln!("agent-mcp: no answer from MavCraft: {e}");
            return EXIT_NO_HOST;
        }
    };
    if hello.revision < NEEDS_REVISION {
        eprintln!(
            "agent-mcp: this MavCraft ({}) is too old for this plugin: update MavCraft",
            hello.app_version
        );
        return EXIT_OLD_HOST;
    }
    let Some(data) = hello
        .data_dir
        .clone()
        .or_else(|| std::env::var(DATA_ENV).ok())
        .map(PathBuf::from)
    else {
        eprintln!("agent-mcp: MavCraft gave no data folder");
        return EXIT_NO_DATA;
    };
    if let Err(e) = std::fs::create_dir_all(&data) {
        eprintln!("agent-mcp: can't use the data folder: {e}");
        return EXIT_NO_DATA;
    }
    let may_fly = hello.permissions.iter().any(|p| p == "flight.command");
    let info_path = data.join(INFO_FILE);
    let token = match token_in(&info_path) {
        Some(t) => t,
        None => match new_token() {
            Ok(t) => t,
            Err(e) => {
                eprintln!("agent-mcp: no random token: {e}");
                return EXIT_NO_DATA;
            }
        },
    };
    let launcher = launcher_copy(&data);

    let jobs = Arc::new(Jobs::default());
    let host: Arc<dyn Host> = Arc::new(ClientHost::new(client.clone()));
    let mcp = McpServer::new(host, jobs.clone());
    let mut app = App {
        client,
        mcp,
        data,
        info_path,
        token,
        launcher,
        may_fly,
        server: None,
        port: None,
    };
    let settings = app.client.settings().unwrap_or_default();
    app.listen(port_of(&settings));

    for ev in events {
        match ev.method.as_str() {
            event::JOB => jobs.update(&ev.params),
            event::SETTINGS => {
                if let Value::Object(m) = &ev.params {
                    let port = port_of(m);
                    if Some(port) != app.port {
                        app.listen(port);
                    }
                }
            }
            event::SHUTDOWN => break,
            _ => {}
        }
    }
    // MavCraft is stopping us (or closed the pipe): stop serving. The token
    // stays, so clients keep working when the plugin starts again.
    app.stop();
    EXIT_OK
}

struct App {
    client: Arc<Client>,
    mcp: McpServer,
    data: PathBuf,
    info_path: PathBuf,
    token: String,
    launcher: Option<PathBuf>,
    may_fly: bool,
    server: Option<HttpServer>,
    /// The port asked for (the setting).
    port: Option<u16>,
}

impl App {
    /// (Re)start the server on `port` and tell the pilot and the bridge.
    fn listen(&mut self, port: u16) {
        self.stop();
        self.port = Some(port);
        match HttpServer::start(self.mcp.clone(), port, self.token.clone()) {
            Ok(s) => {
                let info = ServerInfo {
                    port: s.port(),
                    token: self.token.clone(),
                };
                self.server = Some(s);
                if let Err(e) = write_info(&self.info_path, &info) {
                    eprintln!("agent-mcp: can't write {}: {e}", self.info_path.display());
                }
                self.show(Ok(info.port));
            }
            Err(e) => {
                eprintln!("agent-mcp: can't listen on 127.0.0.1:{port}: {e}");
                self.show(Err(format!(
                    "Can't listen on 127.0.0.1:{port} ({}). Pick another port in this plugin's settings.",
                    first_line(&e.to_string())
                )));
            }
        }
    }

    fn stop(&mut self) {
        if let Some(mut s) = self.server.take() {
            s.stop();
        }
    }

    fn show(&self, port: Result<u16, String>) {
        let info = status(
            port,
            self.may_fly,
            self.launcher.as_deref(),
            &self.data,
            &self.token,
        );
        if let Err(e) = self.client.set_status(&info) {
            eprintln!("agent-mcp: status not shown: {e}");
        }
    }
}

fn first_line(s: &str) -> String {
    s.lines().next().unwrap_or("").chars().take(80).collect()
}

/// The port setting: a whole number from 1024 to 65535, else the default.
/// 0 (any free port) is accepted too, for tests: the manifest keeps the
/// pilot from setting it.
pub fn port_of(settings: &Map<String, Value>) -> u16 {
    let p = settings.get("port").and_then(|v| {
        v.as_u64()
            .or_else(|| v.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as u64))
    });
    match p {
        Some(0) => 0,
        Some(p) if (1024..=65535).contains(&p) => p as u16,
        _ => DEFAULT_PORT,
    }
}

/// The token in an earlier server.json, if it is one of ours.
fn token_in(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let info: ServerInfo = serde_json::from_str(&text).ok()?;
    valid_token(&info.token).then_some(info.token)
}

/// Write server.json for the bridge, readable by this user only.
pub fn write_info(path: &Path, info: &ServerInfo) -> std::io::Result<()> {
    let text = serde_json::to_string_pretty(info)?;
    let tmp = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut o = std::fs::OpenOptions::new();
        o.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            o.mode(0o600);
        }
        let mut f = o.open(&tmp)?;
        f.write_all(text.as_bytes())?;
    }
    std::fs::rename(&tmp, path)
}

/// The program's name on this system.
fn exe_name() -> &'static str {
    if cfg!(windows) {
        "agent-mcp.exe"
    } else {
        "agent-mcp"
    }
}

/// A copy of this program in `<data>/bin/`, for MCP clients to start with
/// `--stdio`: the installed program's path changes with each update, this
/// one doesn't. None if it can't be made (the clients then use the
/// installed program's path).
fn launcher_copy(data: &Path) -> Option<PathBuf> {
    let me = std::env::current_exe().ok()?;
    let bin = data.join("bin");
    let dest = bin.join(exe_name());
    if me == dest {
        return Some(dest);
    }
    let mine = std::fs::read(&me).ok()?;
    if std::fs::read(&dest).ok().as_deref() == Some(&mine[..]) {
        return Some(dest);
    }
    std::fs::create_dir_all(&bin).ok()?;
    let tmp = bin.join(format!("{}.new", exe_name()));
    std::fs::write(&tmp, &mine).ok()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o700)).ok()?;
    }
    // On Windows a running bridge holds the old copy: keep it and use
    // the installed program until the next start.
    match std::fs::rename(&tmp, &dest) {
        Ok(()) => Some(dest),
        Err(_) => {
            let _ = std::fs::remove_file(&tmp);
            dest.exists().then_some(dest).or(Some(me))
        }
    }
}

/// What the plugin's page shows: where the server is and how to connect.
/// The token is only in the copy texts, never in the lines.
pub fn status(
    port: Result<u16, String>,
    may_fly: bool,
    launcher: Option<&Path>,
    data: &Path,
    token: &str,
) -> StatusInfo {
    let mut lines = Vec::new();
    let mut copy = Vec::new();
    match port {
        Ok(port) => {
            lines.push(format!("MCP server on http://127.0.0.1:{port}/mcp"));
            lines.push(
                "Copy a client configuration below. It holds a secret token: keep it to yourself."
                    .into(),
            );
            if let Some(exe) = launcher {
                let exe = exe.display().to_string();
                let data = data.display().to_string();
                copy.push(CopyItem {
                    label: "Claude Code command".into(),
                    text: format!("claude mcp add mavcraft -- \"{exe}\" --stdio --data \"{data}\""),
                });
                copy.push(CopyItem {
                    label: "Client config (stdio)".into(),
                    text: pretty(json!({ "mcpServers": { "mavcraft": { "command": exe, "args": ["--stdio", "--data", data] } } })),
                });
            }
            copy.push(CopyItem {
                label: "Client config (HTTP)".into(),
                text: pretty(json!({ "mcpServers": { "mavcraft": { "type": "http", "url": format!("http://127.0.0.1:{port}/mcp"), "headers": { "Authorization": format!("Bearer {token}") } } } })),
            });
        }
        Err(e) => lines.push(e),
    }
    if !may_fly {
        lines.push(
            "Flight commands aren't allowed: agents can't read or fly vehicles until you allow them."
                .into(),
        );
    } else {
        lines
            .push("Agents see vehicles read only until you grant more under Flight access.".into());
    }
    StatusInfo { lines, copy }
}

fn pretty(v: Value) -> String {
    serde_json::to_string_pretty(&v).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_port_setting_is_checked() {
        let m = |v: Value| v.as_object().unwrap().clone();
        assert_eq!(port_of(&m(json!({}))), DEFAULT_PORT);
        assert_eq!(port_of(&m(json!({ "port": 9000 }))), 9000);
        assert_eq!(port_of(&m(json!({ "port": 9000.0 }))), 9000);
        assert_eq!(port_of(&m(json!({ "port": 80 }))), DEFAULT_PORT);
        assert_eq!(port_of(&m(json!({ "port": "9000" }))), DEFAULT_PORT);
        assert_eq!(port_of(&m(json!({ "port": 0 }))), 0);
    }

    #[test]
    fn the_page_never_shows_the_token() {
        let token = "ab".repeat(32);
        let s = status(
            Ok(9000),
            true,
            Some(Path::new("/d/bin/agent-mcp")),
            Path::new("/d"),
            &token,
        );
        s.check().unwrap();
        assert!(s.lines.iter().all(|l| !l.contains(&token)));
        assert!(s.copy.iter().any(|c| c.text.contains(&token)));
        assert!(s.copy[0].text.contains("--stdio --data \"/d\""));
        let s = status(Err("no".into()), false, None, Path::new("/d"), &token);
        s.check().unwrap();
        assert!(s.copy.is_empty());
    }
}
