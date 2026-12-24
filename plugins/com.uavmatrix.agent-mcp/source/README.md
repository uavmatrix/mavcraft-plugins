# Agent MCP (official, full access)

Lets AI agents on this computer (Claude Code, Claude Desktop, any
[MCP](https://modelcontextprotocol.io) client) read the fleet, fly drones
through MavCraft's command gate and supervisor, read flight logs and propose
changes to a drone's files. It used to be built into
MavCraft; it is now a full-access plugin on the host API, with no more
rights than any other flying plugin.

```text
MCP client ── HTTP on 127.0.0.1 + bearer token ──▶ agent-mcp ── host API (stdin/stdout) ──▶ MavCraft
   (or ── agent-mcp --stdio ── forwards to ──▶)                                       gate · supervisor · limits
```

- **Every tool is a host API call** (`src/tools.rs`): `fleet_describe` →
  `flight.vehicles`, `vehicle_state` → `flight.state`, `params_get` →
  `flight.params`, `plan_validate` → `flight.validate`, `plan_run` and `act`
  → `flight.run`, `job_status` → `flight.job` and the `job` notifications
  (long poll up to 30 s), `job_abort` → `flight.abort`, `jobs_list` →
  `flight.jobs`; the `mavcraft://recipes` resource → `flight.recipes`. There
  is no tool that sends MAVLink, sets a mode or writes a parameter, and the
  host API has none either.
- **Flight logs**: `logs_list` → `logs.list`, `log_read` → `logs.read`: the
  logs on this computer through MavCraft's log reader (summary, a moment, a
  field's values, events, parameters), without positions.
- **Files on the drone**: `files_list` → `files.list`, `file_read` →
  `files.read`: the drone MavCraft shows, only while it is disarmed.
  `files_propose` → `files.propose` writes nothing: the pilot gets a card in
  MavCraft, sees every file and what it replaces, and makes the changes or
  closes it; `files_proposal` → `files.proposal` says how it went. At most
  two log or file calls run at once, so they never hold back a `job_abort`.
- **The pilot decides**, in MavCraft: per drone under **Flight access** on
  this plugin's page (read only, ask each job, without asking), and the
  limits under **App › Plugins › Limits for flying plugins**.
- **The server** (`src/http.rs`) listens on 127.0.0.1 only, at the port in
  the plugin's settings (8749 unless the pilot changes it). Every request
  needs `Authorization: Bearer <token>`, the `Host` header must name this
  port and a browser `Origin` must be a loopback one; only JSON `POST /mcp`,
  no event streams, at most 16 connections and 4 waiting long polls, so a
  `job_abort` always gets through.
- **The token** is made on first start and kept with the port in
  `server.json` in the plugin's data folder (`MAVCRAFT_PLUGIN_DATA`,
  readable by the user only). To renew it, stop the plugin, delete
  `server.json` and start it again; then update the clients.
- **The plugin's page** shows where the server is and copy buttons with a
  client configuration (`status.set`); the token is in the copied text, never
  in what the page shows.
- **`--stdio`**: for clients that start a process. `agent-mcp --stdio --data
  <data folder>` forwards each line to the running plugin's server (read
  from `server.json` each time, so MavCraft can start after the client). The
  program copies itself to `<data folder>/bin/` so this path stays the same
  across updates; the copy buttons use it.

Needs MavCraft with host API revision 3 (it exits with code 3 and says so
on an older one).

## Build

Needs Rust. The `mavcraft-plugins` crate (protocol and client only,
`default-features = false`) comes from MavCraft's repository.

```sh
./build.sh                          # the program for this computer, into bin/<platform>/
./build.sh x86_64-pc-windows-msvc   # or another target from plugin.toml
```

Programs are never committed: the registry builds them from this source.
To build against a local MavCraft checkout instead of its `main`, add a
`.cargo/config.toml` here (ignored by git):

```toml
[patch."https://github.com/uavmatrix/mavcraft"]
mavcraft-plugins = { path = "/path/to/mavcraft/crates/mavcraft-plugins" }
```

## Test

```sh
cargo test
cargo clippy --all-targets -- -D warnings
```

`tests/fake_host.rs` runs the real program under a fake MavCraft that speaks
the host API on its stdin and stdout, and talks MCP to it over HTTP and
through `--stdio`: the token, Host and Origin checks, only JSON POSTs, the
tool list, that each tool is one host call (and nothing else reaches
MavCraft), logs and file proposals, refusals and missing grants, long polls woken by `job`
notifications, an abort through the bridge past a waiting long poll, a new
port from the `settings` notification, the token kept across restarts, the
status block without the token, `shutdown`, and an old MavCraft. What the
gate and supervisor decide is tested in MavCraft (`crates/mavcraft-agent`).

## Try it

1. `./build.sh`, then in MavCraft **Plugins › Load from folder…** and pick
   this folder; turn on **App › Plugins › Run unverified full-access
   plugins**.
2. Start a simulator. On the plugin's page, copy **Claude Code command**
   and run it, or paste a client configuration into your MCP client.
3. Under **Flight access**, allow the simulator (*Ask each job* first).
   Ask the agent to describe the fleet, then to take off to 10 m: the job
   waits for **Approve** in the top bar.
4. Ask it what happened in the latest flight log, then to put a small Lua
   script on the simulator: **Review** on the card shows it, and **Make
   changes** writes it.

License: GPL-3.0-or-later (see `LICENSE`).
