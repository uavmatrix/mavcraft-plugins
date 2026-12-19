# AGENTS.md

Guide for contributors and coding agents working on the MavCraft plugin registry.

- `plugins/<id>/listing.json`: the store list (folder name = plugin id). `section`, `reviewed`, `source { repo, path, commit }`.
- `plugins/com.uavmatrix.agent-mcp/source`: the official Agent MCP (full access, GPL, Rust): an MCP server on 127.0.0.1 whose every tool is one host API call (`flight.*`); moved out of MavCraft. Needs host API revision 2. `cargo test` there runs the program under a fake host (`tests/fake_host.rs`); build against a local MavCraft with an uncommitted `.cargo/config.toml` patch (see its README). Only maintainers change files under `plugins/`.
- `examples/`: one example per plugin kind, all MIT, each with a README (what it shows, how to load it, what to try). `rain-watch` (ui; logic in `rain.js`, tested with `node --test`, MavCraft calls in `main.js`), `field-pack` (pack), `quick-commands` (ui: commands, service page, proposals), `simple-cockpit` (ui: replaces the Fly view), `orbit-here` (ui: `flight.command`), `line-sensor` (driver: Rust to WebAssembly, `driver.wasm` checked in), `native-hello` (full access: source and `build.sh` only, never binaries). Keep each in step with its twin in uavmatrix/mavcraft `plugins/` where there is one.
- `templates/`: starter plugins (`hello-gadget`, `hello-pack`, `hello-command`). Keep them minimal and working.
- `scripts/lib.mjs`: shared helpers (listings, fetching a source at its commit, program targets and runners).
- `scripts/build-native.mjs`: builds full-access plugins' programs from source (`--plan` prints the job matrix; one plugin and one runner per job).
- `scripts/build-index.mjs`: builds every listing with the `mavcraft-plugin` CLI into `dist/index.json`, with `package.files` (every file's SHA-256); adds the programs from `--programs`; with `--publish` leaves unreviewed full-access plugins out; keeps published full-access versions as they are.
- `scripts/review.mjs`: whether a changed listing can merge by itself (a community pack) or needs a maintainer (code, a new permission, `flight.command`, `device.port`, `ui.replace`, `system.full`, `vehicle.scripts`, official, removals).
- `scripts/upload-packages.mjs`: one release per plugin version. `scripts/check-pr.mjs`: listing and pull request rules; writes the changed listings to `$GITHUB_OUTPUT`.
- `.github/workflows/check.yml` (pull requests, no secrets, read-only token), `publish.yml` (main: build programs in read-only jobs, then build, upload, sign with `MCPLUGIN_SIGNING_KEY`), `automerge.yml` (`workflow_run` after Check: merges a pack, reading only its `listing.json` from the pull request, then starts Publish).
- The CLI is installed from uavmatrix/mavcraft `main` (`MAVCRAFT_REF`). New manifest keys and permissions work here only once they are on MavCraft's `main`.
- Docs for plugin authors are in `docs/` (`developing.md`, `sdk.md`, `packs.md`, `flying.md`, `drivers.md`, `full-access.md`, `publishing.md`). The app, the sandbox and the SDK are in uavmatrix/mavcraft (`packages/plugin-sdk`, `crates/mavcraft-plugins`, `docs/plugins.md`); keep these docs in step with them. Pilot docs are on docs.uavmatrix.com.

Rules: never use `pull_request_target`; never give pull request jobs secrets or write tokens; never check out or run pull request code in a job with a write token (`automerge.yml` reads the listing as data only); a published version's package never changes; full-access programs are only ever built by the registry from source; no AI attribution lines in commits or pull requests.
