# Full-access plugins

Some things can't run in a sandbox: a vendor's SDK for a camera or a radio, a
custom radio stack, a bridge to another program. A **full-access** plugin
(`kind = "native"` with `[native] program`) ships its own program, which
MavCraft starts as a child process.

That program runs with the user's account's full rights: it can read and
write files, open sockets and serial ports, and start other programs.
MavCraft can't limit what it does; it controls only *when* it runs and what
the host API gives it. That is why it is its own tier:

- the `system.full` permission, risk **full**, above every sandboxed one;
- a red **Full access to this computer** label on its card, its page and in
  App › Plugins, and in the install dialog a mandatory tick, "I understand
  this program can do anything my user account can", at every install and
  every update;
- in the registry: **open source** required, programs **built from source**
  by the registry's CI (never uploaded), each version **reviewed** by a
  maintainer, and the SHA-256 of every file in the signed list. MavCraft
  refuses to install a full-access plugin that isn't reviewed or has no file
  list, and checks the program's hash again before every start;
- never in safe start (`--no-plugins`), and stopped by All plugins off,
  turning it off, the registry's block list, updating, rolling back and
  removing it, and closing MavCraft.

Use it only when nothing else can do the job: a UI plugin, a pack or a
[driver](drivers.md) is always the better choice when it fits.

Example: [examples/native-hello](../examples/native-hello).

## plugin.toml

```toml
id = "com.example.radio-bridge"
name = "Radio bridge"
version = "0.1.0"
api = 1
kind = "native"
author = "Your name"
license = "MIT"                                  # an open-source licence
description = "Bridges the Example radio's SDK to MavCraft."
category = "hardware"
source = "https://github.com/you/radio-bridge"   # required: reviewed and built from source
permissions = ["system.full", "telemetry.read", "notify"]

[native]
# One program per computer it supports (at least one), each a file in the
# package of at most 64 MB, built for that computer (ELF, PE or Mach-O; no
# scripts). Windows programs end in .exe.
program = { "x86_64-unknown-linux-gnu" = "bin/linux-x64/helper", "aarch64-unknown-linux-gnu" = "bin/linux-arm64/helper", "x86_64-pc-windows-msvc" = "bin/win-x64/helper.exe", "aarch64-pc-windows-msvc" = "bin/win-arm64/helper.exe", "x86_64-apple-darwin" = "bin/mac-x64/helper", "aarch64-apple-darwin" = "bin/mac-arm64/helper" }
args = ["--quiet"]        # optional, at most 16, passed as they are (no shell)
```

Targets: `x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`,
`x86_64-pc-windows-msvc`, `aarch64-pc-windows-msvc`, `x86_64-apple-darwin`,
`aarch64-apple-darwin`.

A full-access plugin has `[native]` and nothing that needs a page: no
`entry`, `service`, gadgets, pack contents or driver. Besides `system.full`
it can ask for the host API's permissions (`telemetry.read`, `notify`,
`storage`, `params.propose`, `mission.propose`, `flight.command`, `logs.read`, `vehicle.files`) and
`local.server`. `net` isn't offered: its program can reach any host, so
"only these domains" would be a promise MavCraft can't keep. `[[adds]]` and
`[[commands]]` with an `open` link work as for other plugins.

## When it runs

The program starts when the plugin runs (installed, on, not blocked, not All
plugins off, not safe start) and the pilot agreed to `system.full`, in the
plugin's folder, with `MAVCRAFT_PLUGIN_ID`, `MAVCRAFT_PLUGIN_VERSION`,
`MAVCRAFT_HOST_API` and `MAVCRAFT_PLUGIN_DATA` set. `MAVCRAFT_PLUGIN_DATA` is
the plugin's own data folder (readable by the user only): keep tokens, caches
and state there, not in the plugin's folder, which an update replaces.
Removing the plugin deletes it. A registry plugin's program starts only if its
SHA-256 is still the one the registry signed. Its page shows its state, how
often it was restarted and its log (its stderr, the last 200 lines); **Stop**
holds it until **Start** (or the next start of MavCraft).

If it crashes (exits with an error) it starts again after 2, 10 and 30
seconds, then stays stopped until the pilot presses Start; a run of a minute
or more starts the count again. If it exits with success it stays stopped
until Start.

To stop it, MavCraft sends the `shutdown` notification, waits half a second,
sends SIGTERM to its process group (Unix), waits another half second and then
kills the whole group. On Unix the program runs in a process group of its
own, on Windows in a kill-on-close job object, and on Linux it also gets the
parent-death signal, so nothing it started outlives it.

**Unverified** (loaded from a folder) full-access plugins start only when the
pilot turns on **App › Plugins › Run unverified full-access plugins** (off by
default, shown once one is loaded), and never while any real drone is
connected: only simulators, the demo or a replay, or no drone. A real drone
connecting stops the program at once.

Full-access plugins run on desktop computers only.

## The protocol

The program talks to MavCraft over its **stdin** and **stdout**:
newline-delimited [JSON-RPC 2.0](https://www.jsonrpc.org/specification), one
JSON object per line, UTF-8. The program writes requests to stdout and reads
answers and notifications from stdin; stderr is its log. Answers can come in
any order (match them by `id`).

```text
-> {"jsonrpc":"2.0","id":1,"method":"hello"}
<- {"jsonrpc":"2.0","id":1,"result":{"api":1,"app_version":"0.4.0","plugin":{"id":"com.example.radio-bridge","name":"Radio bridge","version":"0.1.0"},"permissions":["system.full","telemetry.read","notify"],"limits":{...}}}
-> {"jsonrpc":"2.0","id":2,"method":"telemetry.subscribe","params":{"fields":["alt_rel","armed"]}}
<- {"jsonrpc":"2.0","id":2,"result":{"fields":["alt_rel","armed"]}}
<- {"jsonrpc":"2.0","method":"telemetry","params":{"vehicles":[{"sysid":1,"active":true,"sim":true,"values":{"alt_rel":12.3,"armed":true}}]}}
-> {"jsonrpc":"2.0","id":3,"method":"notify","params":{"text":"Above 10 m","level":"info"}}
<- {"jsonrpc":"2.0","id":3,"result":null}
<- {"jsonrpc":"2.0","method":"shutdown","params":{"reason":"stopped by the pilot"}}
```

| Method | Params → result | Permission |
| --- | --- | --- |
| `hello` | `{}` → `{ api, revision, app_version, plugin { id, name, version }, permissions, limits, data_dir }` | none |
| `vehicles` | `{}` → `[{ sysid, class, firmware, armed, sim, active, mode, lat, lon }]` | `telemetry.read` |
| `telemetry.subscribe` | `{ fields }` → `{ fields }` (the ones kept); then a `telemetry` notification every 250 ms | `telemetry.read` |
| `telemetry.unsubscribe` | `{}` → `null` | none |
| `notify` | `{ text, level? }` (info, ok, warn, error) → `null`; a pop-up with the plugin's name, 6 a minute | `notify` |
| `storage.get` / `storage.set` | `{}` → its JSON / `{ value }` → `null` (256 KB) | `storage` |
| `params.get` / `params.propose` | `{ names }` → `{ NAME: value }` / `{ values, note? }` → `{ id, changes }`: the same card as a UI plugin's | `params.propose` |
| `mission.get` / `mission.propose` | `{}` → items / `{ items, note? }` → `{ id, items }`: the same card | `mission.propose` |
| `flight.vehicles` / `flight.run` / `flight.job` / `flight.abort` | as the SDK's `flight.*` ([flying.md](flying.md)): `{ plan }` → `{ ok, job?, refused? }`, `{ id }` → job or `null`, `{ id, reason? }` → bool (`reason` from revision 2: in the job's events and the audit log) | `flight.command` |
| `flight.validate` (rev. 2) | `{ plan }` → `{ ok, refusals, needs_approval }`: what `flight.run` would say now, without running it | `flight.command` |
| `flight.state` (rev. 2) | `{ vehicle }` (system id or the pilot's name for it) → its state now: mode, armed, flying, position, speeds, attitude, battery, GPS, home, link | `flight.command` |
| `flight.params` (rev. 2) | `{ vehicle, names }` (at most 20) → `{ NAME: number \| null }`, read only | `flight.command` |
| `flight.jobs` (rev. 2) | `{}` → its own recent jobs, newest first | `flight.command` |
| `flight.recipes` (rev. 2) | `{}` → `[{ id, firmware, class, vtol, versions, intents }]`: the intents proven in simulation per firmware, frame and version | `flight.command` |
| `logs.list` (rev. 3) | `{ query?, kind?, limit? }` (kind `any`, `tlog`, `bin`, `ulg`) → `{ total, logs: [{ name, path, type, started, lengthS, … }] }`: the flight logs on this computer, newest first | `logs.read` |
| `logs.read` (rev. 3) | `{ log, what, … }` → one look at a log (see below) | `logs.read` |
| `files.list` / `files.read` (rev. 3) | `{ vehicle, path }` → `{ path, entries: [{ name, dir, size }] }` / `{ path, size, text }` (or `base64` when it isn't text; at most 512 KB) | `vehicle.files` |
| `files.propose` / `files.proposal` (rev. 3) | `{ vehicle, changes, note? }` → `{ id, changes }`: a card for the pilot / `{ id }` → `{ state, done, error? }`: how it went (see below) | `vehicle.files` |
| `settings.get` (rev. 2) | `{}` → `{ id: value }`: its `[[settings]]` as the pilot set them, defaults otherwise | none |
| `status.set` (rev. 2) | `{ lines?, copy? }` → `null`: a read-only block on its page, below its state (see below); `{}` clears it | none |

Telemetry fields: `lat`, `lon`, `alt_rel`, `alt_msl`, `has_position`,
`heading`, `groundspeed`, `airspeed`, `climb`, `armed`, `mode`,
`battery_voltage`, `battery_remaining`, `gps_fix`, `gps_sats`, for every
vehicle. Notifications from MavCraft: `telemetry`, `job` (one of its own
flight jobs changed), `settings` (revision 2: the pilot changed one of its
settings; params are every value, as `settings.get` gives them) and
`shutdown`.

**Revisions.** `api` changes only when something breaks. Additions raise
`revision` in `hello` (1 when it is missing): a program that needs revision 2
checks it and says "update MavCraft" instead of failing on an unknown method.
Revision 2 added `flight.validate`, `flight.state`, `flight.params`,
`flight.jobs`, `flight.recipes`, `settings.get`, `status.set`, the `settings`
notification, `flight.abort`'s `reason` and the data folder. Revision 3 added
`logs.*` and `files.*`. A MavCraft without them leaves a plugin that asks for
`logs.read` or `vehicle.files` out of its list.

**Logs.** `log` is `"latest"`, `"open"` (the one open in Log review), or a
name or path from `logs.list`; no other file can be read. `what` is `summary`
(start here), `moment` (`t`, `before?`, `after?`), `values` (`message`,
`field`, `from?`, `to?`, `armed_only?`, `points?`), `fields` (`query`),
`events` (`from?`, `to?`, `query?`) or `params` (`query`). Times are seconds
from the start of the log; positions are left out. Wait up to two minutes for
the first look at a big log.

**Files on the drone.** `vehicle` is the system id of the drone MavCraft
shows; another one is refused, and so is every call while it is armed.
`changes` is a list of at most 50, made in order: `{ op: "write", path, text
| base64 }`, `{ op: "delete", path }`, `{ op: "mkdir", path }`, `{ op:
"rename", from, to }`, with full paths and never in ArduPilot's `@` folders.
Nothing is written before the pilot has reviewed the files and pressed **Make
changes**. A file is sent as `<name>.new` and the old one waits as `<name>.old`
until the new one is in place, so those two names must be free. `files.proposal` says `waiting`, `working`, `done`, `failed`
(after `done` changes, with `error`) or `dismissed`.

**Settings.** A full-access plugin can have `[[settings]]` in plugin.toml,
like a UI plugin ([sdk.md](sdk.md#settings)); its page shows them, the
program reads them with `settings.get` and hears of changes through the
`settings` notification.

**The status block.** `status.set` puts up to 12 lines (each at most 200
characters, plain text) and up to 4 copy buttons on the plugin's page:
`{ "lines": ["Listening on 127.0.0.1:8749"], "copy": [{ "label": "Client
config", "text": "..." }] }`. A copy button shows only its label (at most 40
characters) and puts its `text` (at most 4 KB) on the clipboard, so it can
hold a secret such as a token: MavCraft never shows or logs it. The block
goes when the program stops.

Errors: `-32700` parse, `-32600` invalid request, `-32601` unknown method,
`-32602` bad params, `-32001` not permitted (no permission, or the pilot
hasn't agreed), `-32002` rate limited, `-32003` too large, `-32004` refused
(no vehicle, a bad value, the gate said no), `-32005` unavailable (no main
window, stopping).

Limits: a request line at most 256 KB, 50 requests a second and 8 waiting for
their answer at once; MavCraft's lines at most 1 MB; a log line is cut at 500
characters and at most 100 log lines a second are kept. A program that
doesn't read its stdin loses notifications, not its turn.

**Flight commands go only through the gate.** A full-access program could
technically open a serial port or a MAVLink socket itself; MavCraft can't
prevent that, which is why the label is the biggest and the review is
mandatory. The registry's review refuses programs that command vehicles any
other way than through `flight.*`.

## In Rust

The `mavcraft-plugins` crate has the protocol (`native_api`: methods, events,
error codes, limits, the types) and a small blocking client. A program
depends on it without MavCraft's host side:

```toml
[dependencies]
mavcraft-plugins = { git = "https://github.com/uavmatrix/mavcraft", default-features = false }
```

```rust
use mavcraft_plugins::native_api::{event, method, Client};

let (client, events) = Client::stdio();
let hello = client.hello()?;
client.call(method::TELEMETRY_SUBSCRIBE, serde_json::json!({ "fields": ["alt_rel"] }))?;
for ev in events {
    match ev.method.as_str() {
        event::TELEMETRY => { /* ev.params: TelemetryFrame */ }
        event::SHUTDOWN => break,
        _ => {}
    }
}
```

Any language works: the protocol is lines of JSON on stdin and stdout.

## Building for the registry

The registry builds your programs; never commit them (add `bin/` to
`.gitignore`). Your plugin folder needs a `build.sh` that takes a target
name and writes the program to the path `[native] program` names for it:

```sh
./build.sh x86_64-unknown-linux-gnu    # writes bin/linux-x64/helper
./build.sh aarch64-apple-darwin        # writes bin/mac-arm64/helper
```

The registry runs it once per target, on a computer of that kind (Linux x64,
Linux arm64, Windows, macOS), in bash (Git Bash on Windows), with Rust
stable, Node 22 and the platform's usual build tools installed. It has
network access while building, so a lock file (`Cargo.lock`,
`package-lock.json`) is expected, to make sure the reviewed dependencies are
the ones built. A listing whose commit already has a file at a program's path
is refused.

After the build, `mavcraft-plugin pack` writes the package and the SHA-256 of
every file in it. The file hashes go into the plugin's entry in the signed
list (`package.files`), so the signature covers each program. See
[publishing.md](publishing.md#full-access-plugins).

## Trying it

Build the program for your computer, then **Plugins › Load from folder…**,
and turn on **App › Plugins › Run unverified full-access plugins**.
`mavcraft-plugin check` needs every program in `[native] program`, so it
fails until all are built; MavCraft loads the folder with the one for this
computer.
