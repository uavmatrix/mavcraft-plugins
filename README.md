# MavCraft plugins

**The open plugin registry for [MavCraft GCS](https://github.com/uavmatrix/mavcraft)**, the ground control station for ArduPilot and PX4 drones.
Plugins add gadgets, themes, map data, commands, device drivers, tools and new behaviour to MavCraft without changing the app. Anyone can write one and list it here.

![The Plugins page in MavCraft](docs/images/plugins-page.png)

[![Check](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/check.yml/badge.svg)](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/check.yml)
[![Publish](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/publish.yml/badge.svg)](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/publish.yml)

## What this repository is

| | |
| --- | --- |
| [`plugins/`](plugins) | The store list. One folder per plugin, with a `listing.json` that points at the plugin's source code, pinned to a commit. An official plugin by UAVmatrix may keep its source next to its listing (`plugins/<id>/source`). |
| [`examples/`](examples) | Complete example plugins by UAVmatrix, one for each kind (see below). Read them to see how a plugin is built. |
| [`templates/`](templates) | The smallest working plugins: [a gadget](templates/hello-gadget), [a pack](templates/hello-pack), [a command](templates/hello-command). Copy one to start your own. |
| [`docs/`](docs) | [Developer guide](docs/developing.md), [SDK reference](docs/sdk.md), [packs](docs/packs.md), [flying plugins](docs/flying.md), [drivers](docs/drivers.md), [full-access plugins](docs/full-access.md), [listing and review](docs/publishing.md). |
| [`blocked.json`](blocked.json) | Plugins MavCraft must turn off. |
| [`scripts/`](scripts), [`.github/workflows`](.github/workflows) | Build, check, sign and publish the store list. |

Plugin code lives in each author's own repository. This repository holds only the list, the examples and the tools. When a listing is merged, the **Publish** workflow builds the plugin from its pinned commit, uploads the package and signs the new list. MavCraft reads that signed list.

## Kinds of plugins

| Kind | What it is | Example |
| --- | --- | --- |
| **Pack** | Data only: colour themes (with an optional style sheet), HUD layouts, map layers, preflight checklists, Lua scripts for the drone. Nothing of it runs. | [field-pack](examples/field-pack) |
| **UI plugin** | A small web page in a sandbox: gadgets, commands in Ctrl+K and the map and vehicle menus, a service page with no window, parameter and mission proposals, a view that stands in for a built-in one. | [rain-watch](examples/rain-watch), [quick-commands](examples/quick-commands), [simple-cockpit](examples/simple-cockpit) |
| **Flying plugin** | A UI plugin with `flight.command`: sends typed plans through MavCraft's command gate. Simulators only for now. | [orbit-here](examples/orbit-here) |
| **Driver** | WebAssembly that reads one device on the port the pilot assigns and publishes values. | [line-sensor](examples/line-sensor) |
| **Full-access plugin** | Its own program, with the user's full rights on the computer. Open source, built by the registry, always reviewed. | [native-hello](examples/native-hello), [Agent MCP](plugins/com.uavmatrix.agent-mcp/source) (official) |

## Using plugins in MavCraft

1. Open **Plugins** in MavCraft's left rail.
2. Pick a plugin. The right-hand panel shows what it is allowed to do, worst first.
3. Click **Install**. Community plugins ask you to tick that you understand the risk, because UAVmatrix hasn't made or fully tested them. Plugins that can fly the drone carry a red **Flies the drone** badge and need their own tick. Full-access plugins carry the biggest red label, **Full access to this computer**, and ask you to tick it at every install and update.
4. The plugin's page lists everything it adds, each with a button: a gadget for the Fly view, a theme to use, a map layer, a checklist to add to preflight, a command, a driver's port to pick.

![Installing a community plugin](docs/images/install-community.png)

Manage plugins under **App › Plugins**: turn one off, roll back an update, remove it, or turn **All plugins off** at once. Start MavCraft with `--no-plugins` to run with every plugin off.

Updates are never installed automatically, and they wait until every drone is disarmed. An update that asks for a new permission asks you again.

## Safety and security

- **Sandboxed.** A UI plugin runs in an isolated frame with no access to MavCraft, your computer or the network. Everything goes through a small SDK, and MavCraft checks every call against the permissions you agreed to.
- **No hidden network.** A plugin can only fetch from the domains it lists in its `plugin.toml`, and only over https.
- **Proposals, not changes.** A plugin can propose parameters or a mission; you review them, and only your **Write** sends them.
- **Flight commands go through MavCraft's safety system.** A plugin that can fly (`flight.command`) sends typed requests, such as take off, go to or return, through the same command gate and supervisor as everything else. It works only on drones you allow, simulators only for now, and you can stop it at any time.
- **A protected safety strip.** While a plugin theme, a replaced view or a flying plugin is active, MavCraft keeps a strip at the bottom of the window that no plugin can cover: armed state, alarms, who is flying (with Stop), and **All plugins off**.
- **Drivers are boxed in.** A driver runs in an interpreter with fuel and memory limits and reaches only the one port you assign.
- **Full access is rare and checked.** A plugin with its own program must be open source; the registry builds it from source, a maintainer reviews every version, and the hash of every file is in the signed list.
- **Signed.** The store list is signed with the registry's Ed25519 key. MavCraft refuses a list it can't verify, and refuses any package, or any file in it, whose SHA-256 differs from the list.
- **Built from source.** Every package is built from the pinned commit by this repository's workflows, never uploaded by hand.
- **Unverified plugins stay in the simulator.** A plugin loaded from a folder runs only with a simulator, the demo or a log replay, unless the pilot allows it on real drones. An unverified plugin never flies a real drone, and an unverified full-access plugin never runs while a real drone is connected.

Found a harmful plugin? [Report it](https://github.com/uavmatrix/mavcraft-plugins/issues/new?template=report_plugin.yml), or see [SECURITY.md](SECURITY.md) for anything sensitive.

## Write your own plugin

```sh
cp -r templates/hello-gadget my-plugin      # or hello-pack, hello-command; then edit my-plugin/plugin.toml
```

In MavCraft, open **Plugins › Load from folder…**, pick `my-plugin`, then add its gadget from the Fly view's **Gadget** menu. Start a simulator from the Simulator drawer (or use Demo mode) so it has a drone to read from. Edit, then use **Reload** in the gadget's menu.

A UI plugin is a small web page:

```text
my-plugin/
  plugin.toml   id, name, version, permissions, gadgets
  index.html    loads _sdk/mavcraft.css and _sdk/mavcraft.js (MavCraft serves them)
  main.js       your code, using window.mavcraft
  icon.svg
```

```js
const mc = window.mavcraft;
await mc.ready;
mc.telemetry.subscribe(["alt_rel", "mode"], (u) => show(u.values));
const r = await mc.net.fetch("https://api.example.com/data"); // only domains in [net]
mc.notify("Something worth knowing", "warn");
```

Rain watch, the example, shows rain in the next two hours where the drone is and warns before it arrives:

![Rain watch gadget and its warning](docs/images/rain-warning.png)

Read the [developer guide](docs/developing.md) for the full walk-through, and the [SDK reference](docs/sdk.md) for every call. Packs, drivers, flying and full-access plugins have their own guides in [`docs/`](docs).

## List it in the store

1. Push your plugin to a public GitHub repository.
2. Open a pull request here that adds `plugins/<your.plugin.id>/listing.json`:

   ```json
   {
     "section": "community",
     "reviewed": false,
     "source": { "repo": "you/my-plugin", "path": ".", "commit": "<full 40-character commit SHA>" }
   }
   ```

3. **Check** builds your plugin from that commit and reports any problem in `plugin.toml`.
4. **Packs** merge by themselves when Check is green. Everything else (code, a new permission, `flight.command`, `device.port`, `ui.replace`, `system.full`, Lua scripts or file changes for the drone) waits for a maintainer to review the code and the permissions.
5. After the merge, it shows in MavCraft under **Community** within the hour.

To update, change `commit` and raise `version` in your `plugin.toml`. A published version never changes. Details in [docs/publishing.md](docs/publishing.md).

## Contributing

Improvements to the examples, the templates, the docs and the workflows are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Questions: [SUPPORT.md](SUPPORT.md).

## Licence

The scripts, docs, templates and examples are [MIT](LICENSE). Each listed plugin has its own licence, named in its `plugin.toml`. The MavCraft app is GPL-3.0-or-later.
