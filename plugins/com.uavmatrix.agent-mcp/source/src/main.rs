//! `agent-mcp`: run by MavCraft (the host API on stdin/stdout), or with
//! `--stdio [--data <folder>]` by an MCP client that starts its servers as
//! a process, forwarding to the running instance.

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = if args.iter().any(|a| a == "--stdio") {
        agent_mcp::stdio::main(&args)
    } else {
        agent_mcp::app::run()
    };
    std::process::exit(code);
}
