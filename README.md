# MavCraft plugins

**The open plugin registry for [MavCraft GCS](https://github.com/uavmatrix/mavcraft)**, the ground control station for ArduPilot and PX4 drones.
Plugins add gadgets, map data, tools and new behaviour to MavCraft without changing the app. Anyone can write one and list it here.

![The Plugins page in MavCraft](docs/images/plugins-page.png)

[![Check](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/check.yml/badge.svg)](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/check.yml)
[![Publish](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/publish.yml/badge.svg)](https://github.com/uavmatrix/mavcraft-plugins/actions/workflows/publish.yml)

## What this repository is

| | |
| --- | --- |
| [`plugins/`](plugins) | The store list. One folder per plugin, with a `listing.json` that points at the plugin's source code, pinned to a commit. |
| [`examples/rain-watch`](examples/rain-watch) | **Rain watch**, a complete example plugin by UAVmatrix. Read it to see how a plugin is built. |
| [`templates/hello-gadget`](templates/hello-gadget) | The smallest working plugin. Copy it to start your own. |
| [`docs/`](docs) | [Developer guide](docs/developing.md), [SDK reference](docs/sdk.md), [listing and review](docs/publishing.md). |
| [`blocked.json`](blocked.json) | Plugins MavCraft must turn off. |
| [`scripts/`](scripts), [`.github/workflows`](.github/workflows) | Build, check, sign and publish the store list. |

Plugin code lives in each author's own repository. This repository holds only the list, the example and the tools. When a listing is merged, the **Publish** workflow builds the plugin from its pinned commit, uploads the package and signs the new list. MavCraft reads that signed list.

## Using plugins in MavCraft

1. Open **Plugins** in MavCraft's left rail.
2. Pick a plugin. The right-hand panel shows what it is allowed to do, worst first.
3. Click **Install**. Community plugins ask you to tick that you understand the risk, because UAVmatrix hasn't made or fully tested them. Plugins that can fly the drone carry a red **Flies the drone** badge and need their own tick.
4. A plugin with a gadget adds it to the Fly view's **Gadget** menu.

![Installing a community plugin](docs/images/install-community.png)

Manage plugins under **App › Plugins**: turn one off, roll back an update, remove it, or turn **All plugins off** at once. Start MavCraft with `--no-plugins` to run with every plugin off.

Updates are never installed automatically, and they wait until every drone is disarmed. An update that asks for a new permission asks you again.

## Safety and security

- **Sandboxed.** A UI plugin runs in an isolated frame with no access to MavCraft, your computer or the network. Everything goes through a small SDK, and MavCraft checks every call against the permissions you agreed to.
- **No hidden network.** A plugin can only fetch from the domains it lists in its `plugin.toml`, and only over https.
- **Flight commands go through MavCraft's safety system.** A plugin that can fly (`flight.command`) sends typed requests, such as take off, go to or return, through the same command gate and supervisor as everything else. It works only on drones you allow, and you can stop it at any time.
- **Signed.** The store list is signed with the registry's Ed25519 key. MavCraft refuses a list it can't verify, and refuses any package whose SHA-256 differs from the list.
- **Built from source.** Every package is built from the pinned commit by this repository's workflows, never uploaded by hand.
- **Unverified plugins stay in the simulator.** A plugin loaded from a folder runs only with a simulator, the demo or a log replay, unless the pilot allows it on real drones.

Found a harmful plugin? [Report it](https://github.com/uavmatrix/mavcraft-plugins/issues/new?template=report_plugin.yml), or see [SECURITY.md](SECURITY.md) for anything sensitive.

## Write your own plugin

```sh
cp -r templates/hello-gadget my-plugin      # then edit my-plugin/plugin.toml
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

Read the [developer guide](docs/developing.md) for the full walk-through, and the [SDK reference](docs/sdk.md) for every call.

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

3. **Check** builds your plugin from that commit and reports any problem in `plugin.toml`. A maintainer reviews the code and the permissions.
4. After the merge, it shows in MavCraft under **Community** within the hour.

To update, change `commit` and raise `version` in your `plugin.toml`. A published version never changes. Details in [docs/publishing.md](docs/publishing.md).

## Contributing

Improvements to the example, the template, the docs and the workflows are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Questions: [SUPPORT.md](SUPPORT.md).

## Licence

The scripts, docs, template and the Rain watch example are [MIT](LICENSE). Each listed plugin has its own licence, named in its `plugin.toml`. The MavCraft app is GPL-3.0-or-later.
