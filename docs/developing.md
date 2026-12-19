# Developing a MavCraft plugin

This guide takes you from an empty folder to a plugin running in MavCraft. For every SDK call see [sdk.md](sdk.md); to list your plugin in the store see [publishing.md](publishing.md).

## What you need

- [MavCraft GCS](https://uavmatrix.com) 0.2 or newer.
- A text editor. No build step is needed: a plugin is plain HTML, CSS and JavaScript. You may use a bundler if you like, as long as the folder you ship contains the built files.
- Optional: the `mavcraft-plugin` tool to check and pack, which needs [Rust](https://rustup.rs):

  ```sh
  cargo install --locked --git https://github.com/uavmatrix/mavcraft mavcraft-plugins --bin mavcraft-plugin
  ```

## Kinds of plugins

| Kind | What it is | Status |
| --- | --- | --- |
| `ui` | A web page shown as one or more Fly view gadgets. | Available (API 1) |
| `pack` | Data only, such as themes, layouts, map layers and checklists. Nothing runs. | Coming |
| `native` | Built into MavCraft by UAVmatrix (for example the Agent MCP). | UAVmatrix only |

This guide is about `ui` plugins.

## 1. Start from the template

```sh
git clone https://github.com/uavmatrix/mavcraft-plugins
cp -r mavcraft-plugins/templates/hello-gadget my-plugin
```

```text
my-plugin/
  plugin.toml   what the plugin is and what it may do
  index.html    the page MavCraft shows in the gadget
  main.js       your code
  style.css
  icon.svg      shown in the store (square, simple, works on dark grey)
  README.md
```

## 2. Edit plugin.toml

```toml
id = "com.yourname.my-plugin"   # reverse domain you own; lower case, digits and hyphens; can never change once listed
name = "My plugin"              # shown in the store; keep it short
version = "0.1.0"               # semver; every published version must be new
api = 1                         # the plugin API you wrote it for
mavcraft = ">=0.2"              # optional: MavCraft versions it needs
kind = "ui"
author = "Your name"
license = "MIT"                 # an SPDX id; the licence of your code
description = "One or two sentences for the store card."
category = "tools"              # maps, planning, hardware, marine, weather, video, tools, themes, ai, other
source = "https://github.com/yourname/my-plugin"
icon = "icon.svg"
entry = "index.html"
permissions = ["telemetry.read", "gadget"]
vehicles = []                   # optional: copter, plane, vtol, heli, rover, boat, sub, tracker; empty = all
firmware = []                   # optional: ardupilot, px4; empty = both

[net]
domains = []                    # https hosts net.fetch may reach, e.g. ["api.example.com"]

[[gadgets]]
id = "main"                     # unique within the plugin
name = "My gadget"              # shown in the Gadget menu and the gadget's title
width = 240                     # default size in pixels; the pilot can resize
height = 140

[[adds]]                        # optional: anything else it adds, listed on its page with a link
id = "warning"                  # unique within the plugin
kind = "action"                 # settings, gadget, chip, menu, view, map, server, action, other
name = "Rain warning before arming"
open = "gadget:main"            # optional link: gadget:<your gadget>, view:<fly|plan|setup|params|tools>, drawer:<id>
# place = "Top bar"             # where to find it, in words, when there is no link

[i18n.de]                       # optional: translated store text, gadget and adds names
name = "Mein Plugin"
description = "..."
gadgets = { main = "Mein Gadget" }
adds = { warning = "Regenwarnung vor dem Scharfschalten" }
```

Unknown keys are an error, so a typo is caught at once. `mavcraft-plugin check my-plugin` validates the file and that `entry` and `icon` exist.

### Tell pilots where to find it

Your plugin's page in MavCraft lists everything it adds, each with a button that opens it, so pilots don't have to search the app. Every gadget is listed for you: its button adds it to the Fly view, or shows the one already there. List anything else under `[[adds]]`, with `open` (a link) or `place` (where to find it, in words). Links only go to MavCraft's own places: `gadget:<id>`, `view:<view>` or `drawer:<drawer>` (`link`, `sim`, `vehicle`, `outputs`, `preflight`, `safety`, `alerts`, `video`, `map`, `status`, `share`, `assistant`, `logs`, `app`, `help`). `[[adds]]` needs a MavCraft version that knows it, so set `mavcraft` to that version or newer when you use it.

### Permissions

Ask only for what you use. The pilot sees the list, worst first, before installing, and an update that adds a permission asks again.

| Permission | Gives | Shown as |
| --- | --- | --- |
| `telemetry.read` | the active vehicle's values, and the list of vehicles | low risk |
| `gadget` | gadgets, and settings saved with the pilot's layout | low risk |
| `notify` | short pop-ups with your plugin's name (6 a minute) | low risk |
| `storage` | one JSON object of up to 256 KB, kept between runs | low risk |
| `net` | https GET to the domains in `[net]`, made by MavCraft | medium risk |
| `flight.command` | typed flight requests through MavCraft's command gate | high risk, "Flies the drone" |

There is no way to send raw MAVLink, change parameters, open links, read files or run programs. `flight.command` is not yet open to UI plugins; it will go through the same command gate and supervisor as the Agent MCP.

## 3. Write the page

`index.html` loads the SDK and the look that MavCraft serves at `_sdk/`:

```html
<link rel="stylesheet" href="_sdk/mavcraft.css" />
<script src="_sdk/mavcraft.js"></script>
<script src="main.js" defer></script>
```

`_sdk/mavcraft.css` sets the page background, font and colours to match MavCraft and follows the pilot's theme. Use its CSS variables (`--fg`, `--dim`, `--panel`, `--line`, `--primary`, `--ok`, `--warn`, `--bad`) and classes (`mc-title`, `mc-num`, `mc-dim`, `mc-chip`, `mc-btn`) so your gadget looks like the rest of the app.

`main.js` uses `window.mavcraft`:

```js
const mc = window.mavcraft;
mc.ready.then((info) => {
  mc.telemetry.subscribe(["alt_rel", "mode"], (u) => {
    // u.vehicle is null when no drone is connected.
    render(u.vehicle, u.values);
  });
});
```

Everything is asynchronous and returns a promise. A call your plugin has no permission for is rejected with an error that names the permission.

### Things the sandbox doesn't allow

The page runs in `<iframe sandbox="allow-scripts">` with a strict Content Security Policy, so:

- no `fetch`, `XMLHttpRequest` or WebSocket: use `mc.net.fetch`;
- no `localStorage`, `IndexedDB` or cookies: use `mc.storage` and `mc.gadget.setConfig`;
- no remote scripts, styles, fonts or images: ship everything in your folder (`data:` images are fine);
- no `alert`, `confirm`, pop-up windows, forms that navigate, or nested frames;
- no access to the MavCraft window, the Tauri API or the computer.

### Language and units

`info.lang` is MavCraft's language (`en`, `de`, `nb`, `zh-Hans`...), and the `lang` event fires when the pilot changes it. `mc.t(table, key, vars)` picks your own string for it, falling back to English. Telemetry is always metric (metres, m/s, degrees); `info.units` says what the pilot wants to see (for example `alt: "ft"`), so convert before you show it.

## 4. Run it in MavCraft

1. Start a simulator: **Simulator** drawer, or start MavCraft with Demo mode.
2. **Plugins › Load from folder…** and pick your folder. It installs as **Unverified**.
3. Fly view › **Gadget** and pick your gadget from the plugin list.
4. After editing, open the gadget's menu (right-click its title) and click **Reload**. Changes to `plugin.toml` need **Load from folder…** again.

An unverified plugin runs only while every connected drone is a simulator, or in Demo mode or a log replay. It stops when a real drone connects, unless the pilot turns on **App › Plugins › Unverified plugins on real drones**.

### Debugging

- Errors in your page and its `console.log` output appear in the webview's developer tools in a development build of MavCraft (`npm run tauri dev`), with your frame listed as `mcplugin://`.
- Keep your logic in a separate file with no MavCraft in it, as Rain watch does with `rain.js`, and test it with `node --test`.
- If a call never resolves, check that you waited for `mc.ready` and that the value you pass is plain JSON.

## 5. Check and pack

```sh
mavcraft-plugin check my-plugin
mavcraft-plugin pack my-plugin my-plugin.mcplugin   # prints SHA-256 and size
```

Packing is reproducible: the same files always give the same bytes. Dot files and `node_modules` are left out. A package may hold up to 1,000 files and 25 MB.

## 6. Publish

Put the folder in a public GitHub repository and open a pull request here. See [publishing.md](publishing.md).

## Good plugins

- Do one thing well, and make it readable at a glance from the pilot's seat.
- Never block or nag the pilot. Pop-ups only for things worth knowing in flight.
- Work with no drone, with a drone without GPS, and offline. Say what you are waiting for.
- Keep `net` requests rare. Cache with `storage`, honour the service's terms and give it credit.
- Keep secrets out of your plugin: anything you ship is readable.
- Translate at least the store text if you can.

## Example

[examples/rain-watch](../examples/rain-watch) uses every UI permission except `flight.command`: telemetry, `net.fetch` with one domain, `storage` for the last forecast, `notify` for warnings, gadget settings for the warning lead time, and its own strings in three languages.
