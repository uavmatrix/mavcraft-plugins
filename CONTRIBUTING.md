# Contributing

Thanks for helping. There are two ways to contribute here.

## List your plugin

Write it in your own repository, then open a pull request that adds `plugins/<id>/listing.json`. The full steps are in [docs/publishing.md](docs/publishing.md), and how to write a plugin is in [docs/developing.md](docs/developing.md).

One plugin per pull request. Fill in the pull request template.

A pack merges by itself once the checks pass. Anything else (UI plugins, drivers, full-access plugins, a new permission, `flight.command`, `device.port`, `ui.replace`, `system.full`, Lua scripts for the drone) waits for a maintainer's review. Full-access plugins must be open source and are built from source by the registry: don't commit their programs. See [docs/publishing.md](docs/publishing.md#review).

## Improve this repository

Fixes and improvements to the docs, the templates, the examples, the scripts and the workflows are welcome.

1. Open an issue first for anything larger than a fix, so we can agree on it.
2. Keep pull requests small and focused. Titles follow conventional commits in the imperative (`fix: ...`, `docs: ...`, `feat: ...`).
3. Run the checks before pushing:

   ```sh
   node --test examples/*/*.test.js
   node scripts/check-pr.mjs
   MAVCRAFT_PLUGIN=mavcraft-plugin node scripts/build-index.mjs --out dist
   for d in templates/*/ examples/*/; do
     grep -q '^\[native\]' "$d/plugin.toml" || mavcraft-plugin check "$d"
   done
   ```

   `examples/native-hello` is skipped: a full-access plugin's programs aren't committed, so `check` fails until you build them all.

4. Changes to `scripts/`, `.github/` and `blocked.json` are made by maintainers; outside pull requests touching them fail the Check workflow. Open an issue instead.

The app itself, the sandbox and the SDK live in [uavmatrix/mavcraft](https://github.com/uavmatrix/mavcraft); changes to them go there.

## Rules

- Be kind. See the [Code of Conduct](CODE_OF_CONDUCT.md).
- No personal data, credentials or private keys in commits.
- Contributions to this repository are under its [MIT licence](LICENSE).
- Write your own code. Don't copy from other projects unless their licence allows it, and say where it came from.
