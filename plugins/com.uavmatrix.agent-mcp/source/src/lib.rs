//! The Agent MCP: a Model Context Protocol server for MavCraft's agent
//! tools, as a full-access plugin.
//!
//! MavCraft starts this program with the plugin and serves it the host API
//! on its stdin and stdout (`mavcraft_plugins::native_api`). The program
//! serves MCP to agents (Claude Code, Claude Desktop, any MCP client) on
//! 127.0.0.1 only, with a bearer token ([`http`]); clients that start a
//! process run it with `--stdio`, which forwards to the running instance
//! ([`stdio`]). Every tool is a thin shell over a host API call ([`tools`]):
//! MavCraft's command gate and supervisor decide what reaches a vehicle,
//! with the pilot's grants for this plugin (Flight access) and the pilot's
//! limits. There is no tool that sends a MAVLink message, sets a mode or
//! writes a parameter, and the host API has no way to do so either. A change
//! to a file on a vehicle is a proposal the pilot reviews and makes.

pub mod app;
pub mod host;
pub mod http;
pub mod server;
pub mod stdio;
pub mod tools;

pub use http::{HttpServer, ServerInfo};
pub use server::McpServer;

/// The MCP protocol versions this server speaks, newest first.
pub const PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

/// The file in the plugin's data folder with the port and the token.
pub const INFO_FILE: &str = "server.json";

/// The host API revision this program needs (logs, files).
pub const NEEDS_REVISION: u32 = 3;

/// A new random token: 32 bytes as 64 hex characters.
pub fn new_token() -> std::io::Result<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| std::io::Error::other(e.to_string()))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// A token as [`new_token`] makes them.
pub fn valid_token(t: &str) -> bool {
    t.len() == 64 && t.chars().all(|c| c.is_ascii_hexdigit())
}

/// Compare secrets without leaking where they differ through timing.
pub fn same_secret(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_random_and_compared_in_full() {
        let a = new_token().unwrap();
        let b = new_token().unwrap();
        assert!(valid_token(&a));
        assert_ne!(a, b);
        assert!(same_secret(&a, &a.clone()));
        assert!(!same_secret(&a, &b));
        assert!(!same_secret(&a, &a[..63]));
        assert!(!same_secret("", &a));
        assert!(!valid_token("xyz"));
    }
}
