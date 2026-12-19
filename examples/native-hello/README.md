# Hello (full access)

An example **full-access plugin** (`kind = "native"` with `[native]
program`): its own program, which MavCraft starts as a child process. It
says hello, follows each drone's height and shows a pop-up when one climbs
past 10 m.

> **Full access.** This kind of plugin runs with your user account's full
> rights: it can read and write files, use the network and start programs.
> MavCraft can't limit it. Use it only when a UI plugin, a pack or a driver
> can't do the job.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | `system.full`, `[native] program` with one program per computer, and `source` (required) |
| `src/main.rs` | The host API over stdin and stdout (newline-delimited JSON-RPC 2.0) with the client in the `mavcraft-plugins` crate: `hello`, `telemetry.subscribe`, `notify`, the `shutdown` notification |
| `build.sh` | Builds the program for one computer into `bin/<platform>/` |

There are **no programs in this folder**. They are never committed: the
registry builds them from source. So `mavcraft-plugin check` fails here
until each program in `[native] program` is built; that is expected.

## Build

Needs Rust. The `mavcraft-plugins` crate comes from MavCraft's repository.

```sh
./build.sh                          # the program for this computer
./build.sh x86_64-pc-windows-msvc   # or name another target
```

## Try it

1. Build the program for your computer.
2. **Plugins › Load from folder…** and pick this folder. It carries the red
   **Full access to this computer** label, and you must tick that you
   understand.
3. Turn on **App › Plugins › Run unverified full-access plugins**.
4. Start a simulator, take off and climb past 10 m: a pop-up says so. The
   plugin's page shows the program's state and its log.

An unverified full-access plugin never runs while a real drone is connected,
and no full-access plugin runs in safe start (`--no-plugins`).

## The registry build

When a full-access plugin is listed, the registry runs
`./build.sh <target>` once for each target in `[native] program`, on a
computer of that kind, and packs what it built. The SHA-256 of every file
goes into the signed list, and MavCraft checks the program again before
each start. See [docs/publishing.md](../../docs/publishing.md#full-access-plugins).
