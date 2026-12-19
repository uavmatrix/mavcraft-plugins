# Line sensor

An example **driver** (`kind = "driver"`): WebAssembly that teaches MavCraft
a device. This one reads a serial distance sensor that sends one line per
reading, `DIST,<metres>`, and publishes three values: the distance, how many
readings it got, and a status text.

A driver runs inside MavCraft, in an interpreter with fuel and memory limits,
on the one port the pilot assigns. It can read and write that port and
publish the values listed in `plugin.toml`. Nothing else: no MAVLink, no
flight commands, no files, no other network.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | `[driver]`: the module, the port type, the start speed and the values |
| `src/lib.rs` | The driver in Rust (`no_std`, no allocator): `alloc`, `init`, `on_bytes`, `on_tick`, and the host functions `mc_write`, `mc_value_f64`, `mc_value_text`, `mc_log` |
| `build.sh` | Builds `driver.wasm` |
| `driver.wasm` | The built module (about 20 KB), so you can try it without Rust |

## Build

```sh
rustup target add wasm32-unknown-unknown   # once
./build.sh                                  # writes driver.wasm
```

Any language that compiles to WebAssembly without WASI works.

## Try it

1. **Plugins › Load from folder…** and pick this folder.
2. On its page, pick the serial port and speed, then press **Start**.
   Without a sensor, use a USB serial adapter with its TX and RX wired
   together and a terminal, or a virtual serial pair
   (`socat -d -d pty,raw,echo=0 pty,raw,echo=0` on Linux), and send
   `DIST,1.23` lines.
3. The page shows its values. **Distance (Line sensor)** also shows in
   Status under *Plugin values*, in the value picker of gadgets and in
   warning rules.

Like every unverified plugin, a driver loaded from a folder runs only while
every drone is a simulator, the demo or a replay. Drivers run on desktop
computers only.
