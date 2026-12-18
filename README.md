# MavCraft plugins

The open plugin registry for [MavCraft GCS](https://github.com/uavmatrix/mavcraft),
and an example plugin to learn from.

- **`plugins/<id>/listing.json`**: one folder per listed plugin. It points at
  the plugin's source: a repository, a path in it and a pinned commit.
- **`examples/rain-watch`**: Rain watch, a complete example plugin (a Fly
  view gadget with rain in the next two hours where the drone is, and a
  warning before rain reaches it while it flies). It is also listed in the
  store, so you can install it from MavCraft's Plugins page.
- **`blocked.json`**: plugins MavCraft must turn off.

MavCraft reads the signed list from the `index` release of this repository.
How plugins work, `plugin.toml`, permissions and the SDK are in MavCraft's
[docs/plugins.md](https://github.com/uavmatrix/mavcraft/blob/main/docs/plugins.md).

## Write a plugin

Start from a copy of [examples/rain-watch](examples/rain-watch). A UI plugin is
a small web page:

```text
my-plugin/
  plugin.toml   id, name, version, permissions, gadgets
  index.html    loads _sdk/mavcraft.css and _sdk/mavcraft.js (MavCraft serves them)
  main.js       your code, using window.mavcraft
  icon.svg
```

It runs in a sandbox with no network and no access to MavCraft or the
computer. Everything goes through `window.mavcraft`, and each call is checked
against the permissions in `plugin.toml`:

```js
const mc = window.mavcraft;
await mc.ready;
mc.telemetry.subscribe(["lat", "lon", "armed"], (u) => draw(u.values));
const r = await mc.net.fetch("https://api.example.com/..."); // only hosts in [net]
mc.notify("Something worth knowing", "warn");
```

Try it: in MavCraft open **Plugins › Load from folder…**, pick your folder,
then add its gadget from the Fly view's **Gadget** menu. A plugin loaded from
a folder is marked **Unverified** and runs only with a simulator, the demo or
a log replay.

Check and pack it with the `mavcraft-plugin` tool:

```sh
cargo install --locked --git https://github.com/uavmatrix/mavcraft mavcraft-plugins --bin mavcraft-plugin
mavcraft-plugin check my-plugin
mavcraft-plugin pack my-plugin my-plugin.mcplugin
```

## List it in the store

1. Push your plugin to a public GitHub repository, tag the version.
2. Open a pull request here that adds `plugins/<your.plugin.id>/listing.json`:

   ```json
   {
     "section": "community",
     "reviewed": false,
     "source": { "repo": "you/my-plugin", "path": ".", "commit": "<full 40-character commit SHA>" }
   }
   ```

3. The **Check** workflow fetches that commit, validates `plugin.toml` and
   builds the package. A maintainer reviews it; plugins that can fly the drone
   (`flight.command`) or reach the network get a closer look.
4. When it merges, **Publish** uploads the package as a release
   (`<id>-v<version>`), signs the new list and MavCraft shows it within the
   hour, under **Community**. To update, change the commit in the same file
   and raise `version` in your `plugin.toml`; a published version never
   changes.

Community plugins always show a warning in MavCraft that the pilot must tick
before installing: they aren't made or fully tested by UAVmatrix. Plugins by
UAVmatrix are under **By UAVmatrix**.

## Security

- The list is signed with the registry's Ed25519 key (`MCPLUGIN_SIGNING_KEY`,
  a secret only the **Publish** workflow on `main` can use). MavCraft refuses
  a list it can't verify, and a package whose SHA-256 isn't the one in the
  list.
- Pull requests run without secrets and never sign anything.
- To report a harmful plugin, open an issue or email support@uavmatrix.com.
  A plugin added to `blocked.json` is turned off in MavCraft.

## Licence

The registry scripts and the example plugin are MIT. Each listed plugin has
its own licence, named in its `plugin.toml`.
