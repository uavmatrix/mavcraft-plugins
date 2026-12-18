# AGENTS.md

Guide for contributors and coding agents working on the MavCraft plugin registry.

- `plugins/<id>/listing.json`: the store list (folder name = plugin id). `section`, `reviewed`, `source { repo, path, commit }`.
- `examples/rain-watch`: the example plugin; logic in `rain.js` (tested with `node --test`), MavCraft calls in `main.js`.
- `templates/hello-gadget`: the starter plugin. Keep it minimal and working.
- `scripts/build-index.mjs`: builds every listing with the `mavcraft-plugin` CLI into `dist/index.json`. `scripts/upload-packages.mjs`: one release per plugin version. `scripts/check-pr.mjs`: listing and pull request rules.
- `.github/workflows/check.yml` (pull requests, no secrets) and `publish.yml` (main: build, upload, sign with `MCPLUGIN_SIGNING_KEY`).
- Docs for plugin authors are in `docs/`. The app, the sandbox and the SDK are in uavmatrix/mavcraft (`packages/plugin-sdk`, `crates/mavcraft-plugins`); keep `docs/sdk.md` in step with them.

Rules: never use `pull_request_target`; never give pull request jobs secrets or write tokens; a published version's package never changes; no AI attribution lines in commits or pull requests.
