# Listing a plugin in the store

## How the store works

```text
your repo (code, pinned commit)
        │  pull request: plugins/<id>/listing.json
        ▼
Check workflow ── builds the plugin from that commit, validates plugin.toml
        │  a pack: merges by itself when green
        │  anything else: maintainer review, merge
        ▼
Publish workflow ── package as release <id>-v<version>, signs index.json
        ▼
MavCraft ── reads the signed list at start, about hourly and when Plugins opens
```

Nothing installs by itself. Pilots install, and updates wait until every drone is disarmed.

## Your first listing

1. Put your plugin in a **public GitHub repository**. It can be the repository root or a folder in it.
2. Make sure `mavcraft-plugin check <folder>` passes, and try it in MavCraft with a simulator (see [developing.md](developing.md)).
3. Commit, push, and copy the full 40-character commit SHA (`git rev-parse HEAD`). Tagging it (for example `v1.0.0`) is good practice, but the commit is what counts.
4. Fork this repository and add `plugins/<your plugin id>/listing.json`. The folder name must be the `id` in your `plugin.toml`.

   ```json
   {
     "section": "community",
     "reviewed": false,
     "source": {
       "repo": "yourname/my-plugin",
       "path": ".",
       "commit": "0123456789abcdef0123456789abcdef01234567"
     }
   }
   ```

   | Key | Meaning |
   | --- | --- |
   | `section` | `"community"`. Only UAVmatrix's own plugins are `"official"`. |
   | `reviewed` | Leave `false`. A maintainer sets it after a code review. Full-access plugins are listed only with `true`. |
   | `source.repo` | `owner/name` on GitHub. |
   | `source.path` | Folder in that repository holding `plugin.toml`; `.` for the root. |
   | `source.commit` | Full commit SHA. Branches and tags are not accepted, so what was reviewed is what ships. |

5. Open a pull request and fill in the template. One plugin per pull request.

## What the checks do

**Check** runs on every pull request, with no secrets:

- fetches each listed plugin at its pinned commit and runs `mavcraft-plugin check` (manifest, permissions, `[net]` domains, file names, sizes, and the files a plugin names: theme style sheets, HUD layouts, GeoJSON, scripts, a driver's `.wasm`, a full-access plugin's programs);
- builds full-access plugins' programs from source, one plugin and one kind of computer per job (see [Full-access plugins](#full-access-plugins));
- packs each plugin exactly as Publish will, with the SHA-256 of every file in it;
- validates every `listing.json`, and that a pull request from outside the maintainers doesn't touch `official` listings, `reviewed`, `blocked.json`, scripts, workflows or the code of a plugin listed from this repository (`"repo": "self"`, such as `examples/rain-watch`);
- runs the examples' tests and checks the template and the examples;
- says in its **Review** step whether the pull request can merge by itself or needs a maintainer, and why.

## Review

**Packs merge by themselves.** A pull request that only adds or updates one `listing.json` for a community **pack** is merged by the **Auto-merge packs** workflow as soon as Check is green on its newest commit. A pack is data that MavCraft uses itself (themes, HUD layouts, map layers, checklists); nothing of it runs, and Check reads every file.

**Everything else waits for a maintainer**, who reads the code at the pinned commit before merging:

| What | Why |
| --- | --- |
| UI plugins, drivers, full-access plugins | They are code. |
| A permission the published version didn't have | The pilot is asked again; so are we. |
| `vehicle.files` | It can propose changes to files on the drone, such as the scripts it runs. |
| `flight.command` | It can fly the drone. Needs a recorded simulator test of what it does. |
| `device.port` | A driver writes to a device on the pilot's computer. The reviewer checks that the `.wasm` comes from the source next to it. |
| `ui.replace` | It stands in for a built-in view; it must stay readable and honest about what it is. |
| `system.full` | Full access to the pilot's computer. See [Full-access plugins](#full-access-plugins). |
| `vehicle.scripts`, even in a pack | A Lua script on the flight controller can do anything the autopilot can. |
| Removing a listing, `official` listings | Maintainers only. |

Expect questions about:

- **Permissions.** Each one must be used, and the store text must say why. `net` domains must be the services the plugin needs, nothing broader.
- **Behaviour in flight.** No nagging pop-ups, no heavy work every frame, sensible behaviour with no drone, no GPS or no network. Commands and service pages stay quiet until asked; proposals explain themselves in their note.
- **Data.** What leaves the computer, to whom, and whether the plugin's description says so. No tracking or analytics without the pilot's clear consent.
- **Licence.** The licence in `plugin.toml` matches the repository, and any data or icons you ship may be redistributed.
- **Honesty.** The name, description and icon say what the plugin does, and don't pose as UAVmatrix or another author. A theme or a replaced view must not hide or imitate MavCraft's warnings.

`reviewed: true` means a maintainer has read that version's code. It is not a promise that it is safe to fly with. Community plugins always show a warning the pilot must tick before installing. A new commit needs a new review: Check fails when `source.commit` changes while `reviewed` stays `true`.

## Full-access plugins

A full-access plugin (`kind = "native"`, `[native] program`, `system.full`) runs its own program with the pilot's full rights, so the registry is strict about it:

1. **Open source.** `source` in `plugin.toml` is required and the licence must be an open-source one (not `LicenseRef-…`, `UNLICENSED` or proprietary). The repository must be public.
2. **Built from source by the registry.** Don't commit the programs (`bin/` in `.gitignore`); Check refuses a commit that has a file at a program's path. Your folder needs a `build.sh` that takes a target (`./build.sh x86_64-unknown-linux-gnu`) and writes the program to the path `[native] program` names for it. The registry runs it once per target on a computer of that kind: Linux x64 (`ubuntu-latest`), Linux arm64 (`ubuntu-24.04-arm`), Windows x64 and arm64 (`windows-latest`, in Git Bash) and macOS arm64 and x64 (`macos-latest`), with Rust stable and Node 22. Commit a lock file so the dependencies built are the ones reviewed.
3. **Reviewed.** A maintainer reads the code, merges the listing and then sets `reviewed: true` in it. Publish leaves an unreviewed full-access plugin out of the list, and MavCraft refuses to install one that isn't reviewed. The review refuses a program that commands vehicles any other way than through the host API's `flight.*` (the command gate).
4. **Hashed and signed.** `mavcraft-plugin pack` writes the SHA-256 of every file in the package; they go into the plugin's entry in the signed list (`package.files`). MavCraft checks every file after unpacking and the program again before each start.

A published version is never rebuilt: its programs can't be rebuilt to the same bytes, so Publish keeps the published package as it is. To change anything, raise `version`.

To check a full-access plugin locally, build the program for every target in `[native] program` first (`mavcraft-plugin check` needs them all), or try it in MavCraft with only the one for your computer.

## Updating

1. Raise `version` in your `plugin.toml` and commit.
2. Open a pull request that changes `source.commit` in your `listing.json`.

A published version never changes. If the package for an existing version would differ, that plugin keeps its published package in the list and Publish fails at the end, asking for a new version.

One plugin never holds back the others or the block list. If a listing can't be built (its repository or commit is gone, a program didn't build), Publish keeps the version already published, or leaves a new plugin out, still signs and uploads the list with every other update and `blocked.json`, and then fails so a maintainer looks. Blocked plugins aren't built at all. Pull request checks stay strict. Pilots see the update in the store, and are asked again if it adds a permission.

## Removing and blocking

- To delist your plugin, open a pull request that deletes its folder. Installed copies keep working but get no updates.
- Maintainers add a plugin id to `blocked.json` when a plugin turns out to be harmful. MavCraft then turns it off: plugins that can fly at once, others at the next disarm.

## The signed list

`index.json` (`format = 1`) lists `plugins` and `blocked` ids. Each entry has `section`, `reviewed`, `manifest`, `package { url, sha256, size, files }`, `commit` and `published`. `files` maps each path in the package to its SHA-256, so the signature covers every file; MavCraft checks them after unpacking (nothing missing, changed or extra), and a full-access plugin can't be installed without them. `index.json.sig` is the base64 Ed25519 signature of the exact bytes.

## For maintainers

- To review a plugin that isn't a pack, read the code at the pinned commit and try it with a simulator. Merge the author's pull request with `"reviewed": false` (Check refuses `true` from outside the maintainers), then set `"reviewed": true` in a pull request of your own. Until then a full-access plugin is left out of the list, and others show as not reviewed.
- Auto-merge needs **Settings › Actions › Allow GitHub Actions to create and approve pull requests** and branch rules that let the workflow merge once Check passes. Its merge doesn't start Publish by itself, so it starts Publish afterwards.
- Merge with a squash commit. Publish runs on `main`: it builds every listing, uploads new packages, signs `index.json` with the `MCPLUGIN_SIGNING_KEY` secret and replaces the files on the `index` release.
- The registry's public key is printed in every Publish log and must match one of `registry::KEYS` in MavCraft (`crates/mavcraft-plugins/src/registry.rs`).
- To rotate the key, add the new public key to MavCraft first, release it, then change the secret.
