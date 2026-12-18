# Listing a plugin in the store

## How the store works

```text
your repo (code, pinned commit)
        │  pull request: plugins/<id>/listing.json
        ▼
Check workflow ── builds the plugin from that commit, validates plugin.toml
        │  maintainer review, merge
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
   | `reviewed` | Leave `false`. A maintainer sets it after a code review. |
   | `source.repo` | `owner/name` on GitHub. |
   | `source.path` | Folder in that repository holding `plugin.toml`; `.` for the root. |
   | `source.commit` | Full commit SHA. Branches and tags are not accepted, so what was reviewed is what ships. |

5. Open a pull request and fill in the template. One plugin per pull request.

## What the checks do

**Check** runs on every pull request, with no secrets:

- fetches each listed plugin at its pinned commit and runs `mavcraft-plugin check` (manifest, permissions, `[net]` domains, file names, sizes);
- packs it exactly as Publish will, so the package hash in the review is the one pilots get;
- validates every `listing.json`, and that a pull request from outside the maintainers doesn't touch `official` listings, `reviewed`, `blocked.json`, scripts or workflows;
- runs the example's tests and checks the template.

## Review

A maintainer reads the code at the pinned commit before merging. Expect questions about:

- **Permissions.** Each one must be used, and the store text must say why. `net` domains must be the services the plugin needs, nothing broader.
- **Behaviour in flight.** No nagging pop-ups, no heavy work every frame, sensible behaviour with no drone, no GPS or no network.
- **Data.** What leaves the computer, to whom, and whether the plugin's description says so. No tracking or analytics without the pilot's clear consent.
- **Licence.** The licence in `plugin.toml` matches the repository, and any data or icons you ship may be redistributed.
- **Honesty.** The name, description and icon say what the plugin does, and don't pose as UAVmatrix or another author.

Plugins that ask for `flight.command` (once available to community plugins) also need a recorded simulator test and a closer review.

`reviewed: true` means a maintainer has read that version's code. It is not a promise that it is safe to fly with. Community plugins always show a warning the pilot must tick before installing.

## Updating

1. Raise `version` in your `plugin.toml` and commit.
2. Open a pull request that changes `source.commit` in your `listing.json`.

A published version never changes. If the package for an existing version would differ, Publish fails and asks for a new version. Pilots see the update in the store, and are asked again if it adds a permission.

## Removing and blocking

- To delist your plugin, open a pull request that deletes its folder. Installed copies keep working but get no updates.
- Maintainers add a plugin id to `blocked.json` when a plugin turns out to be harmful. MavCraft then turns it off: display plugins at the next disarm, plugins that can fly at once.

## For maintainers

- Merge with a squash commit. Publish runs on `main`: it builds every listing, uploads new packages, signs `index.json` with the `MCPLUGIN_SIGNING_KEY` secret and replaces the files on the `index` release.
- The registry's public key is printed in every Publish log and must match one of `registry::KEYS` in MavCraft (`crates/mavcraft-plugins/src/registry.rs`).
- To rotate the key, add the new public key to MavCraft first, release it, then change the secret.
