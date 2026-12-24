# Developing a MavCraft plugin

This guide takes you from an empty folder to a plugin running in MavCraft. For every SDK call see [sdk.md](sdk.md); to list your plugin in the store see [publishing.md](publishing.md).

## What you need

- [MavCraft GCS](https://uavmatrix.com) 0.2 or newer. Commands, service pages, proposals, theme style sheets, replaced views, drivers, flying plugins and full-access plugins need a newer MavCraft than gadgets do; an older one refuses a `plugin.toml` with a key or permission it doesn't know. Set `mavcraft` to the version you tested with.
- A text editor. No build step is needed: a plugin is plain HTML, CSS and JavaScript. You may use a bundler if you like, as long as the folder you ship contains the built files.
- Optional: the `mavcraft-plugin` tool to check and pack, which needs [Rust](https://rustup.rs):

  ```sh
  cargo install --locked --git https://github.com/uavmatrix/mavcraft mavcraft-plugins --bin mavcraft-plugin
  ```

## Kinds of plugins

| Kind | What it is | Runs | Guide |
| --- | --- | --- | --- |
| `pack` | Data only: colour themes (with an optional style sheet), HUD layouts, map layers, preflight checklists, Lua scripts for the flight controller. | Nothing of its own runs. | [packs.md](packs.md) |
| `ui` | A web page shown as gadgets, a service page with no window, commands in Ctrl+K and the map and vehicle menus, or a view that stands in for a built-in one. It can propose parameters and missions, and fly simulators through the command gate. | In a sandboxed frame with no access to MavCraft, the network or the computer. Everything goes through the SDK. | this page, [sdk.md](sdk.md), [flying.md](flying.md) |
| `driver` | WebAssembly that reads one device (a sonar, a gas sensor) on the one serial port, UDP or TCP connection the pilot assigns, and publishes named values. | In MavCraft's core, in an interpreter with fuel and memory limits. Desktop only. | [drivers.md](drivers.md) |
| `native` | A **full-access** plugin: its own program, with `[native] program` and the `system.full` permission. | As a separate program with the user's full rights, talking to MavCraft over stdin/stdout. Desktop only. | [full-access.md](full-access.md) |

Pick the first kind that can do the job: a pack before a UI plugin, a UI plugin or a driver before a full-access plugin. The less a plugin can do, the easier it is to review and the more pilots will trust it. Packs are listed in the store without waiting for a maintainer; everything else is reviewed first (see [publishing.md](publishing.md#review)).

Examples for every kind are in [`examples/`](../examples):

| Example | Kind | Shows |
| --- | --- | --- |
| [rain-watch](../examples/rain-watch) | `ui` | a gadget with telemetry, `net.fetch`, storage, pop-ups, gadget settings |
| [field-pack](../examples/field-pack) | `pack` | a theme with a style sheet, a HUD layout, GeoJSON and tile map layers, a checklist, a Lua script |
| [quick-commands](../examples/quick-commands) | `ui` | commands, a service page, parameter and mission proposals |
| [simple-cockpit](../examples/simple-cockpit) | `ui` | a gadget that stands in for the Fly view (`ui.replace`) |
| [orbit-here](../examples/orbit-here) | `ui` | flying a simulator through the command gate (`flight.command`) |
| [line-sensor](../examples/line-sensor) | `driver` | a WebAssembly driver for a serial sensor |
| [native-hello](../examples/native-hello) | `native` | a full-access program on the host API (source only) |

The rest of this page is about `ui` plugins. Everything in `plugin.toml` below the first block (`[[adds]]`, `[[commands]]`, `i18n`) works for every kind unless it says otherwise.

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
firmware = []                   # optional: ardupilot, px4, inav, betaflight; empty = all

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
open = "gadget:main"            # optional link: gadget:<your gadget>, view:<fly|plan|setup|params|tools>, drawer:<id>, settings
# place = "Top bar"             # where to find it, in words, when there is no link

[i18n.de]                       # optional: translated store text, gadget and adds names
name = "Mein Plugin"
description = "..."
gadgets = { main = "Mein Gadget" }
adds = { warning = "Regenwarnung vor dem Scharfschalten" }
```

Unknown keys are an error, so a typo is caught at once. `mavcraft-plugin check my-plugin` validates the file and every file it names (`entry`, `icon`, `service`, and the contents of packs, drivers and full-access plugins).

### Tell pilots where to find it

Your plugin's page in MavCraft lists everything it adds, each with a button that opens it, so pilots don't have to search the app. Every gadget is listed for you: its button adds it to the Fly view, or shows the one already there. List anything else under `[[adds]]`, with `open` (a link) or `place` (where to find it, in words). Links only go to MavCraft's own places: `gadget:<id>`, `view:<view>`, `drawer:<drawer>` (`link`, `sim`, `vehicle`, `outputs`, `preflight`, `safety`, `alerts`, `video`, `map`, `status`, `share`, `assistant`, `logs`, `app`, `help`) or `settings` (your plugin's own [settings](sdk.md#settings), if it has any). `[[adds]]` needs a MavCraft version that knows it, so set `mavcraft` to that version or newer when you use it.

### Permissions

Ask only for what you use. The pilot sees the list, worst first, before installing, and an update that adds a permission asks again.

| Permission | Gives | Kinds | Risk |
| --- | --- | --- | --- |
| `telemetry.read` | the active vehicle's values, the list of vehicles, and running drivers' values | ui, native | low |
| `gadget` | gadgets, and settings saved with the pilot's layout | ui | low |
| `notify` | short pop-ups with your plugin's name (6 a minute) | ui, native | low |
| `storage` | one JSON object of up to 256 KB, kept between runs | ui, native | low |
| `net` | https GET to the domains in `[net]`, made by MavCraft (packs: map tiles from those hosts) | ui, pack | medium |
| `service` | a page with no window (`service = "service.html"`) that runs while the plugin is on, to watch telemetry and answer commands | ui | medium |
| `params.propose` | read the shown vehicle's parameters and propose new values for the pilot to review | ui, native | medium |
| `mission.propose` | read the plan and propose a mission for the pilot to review | ui, native | medium |
| `ui.replace` | show one of its gadgets full size in place of a built-in view, once the pilot turns that on (`[[replaces]]`) | ui | medium |
| `local.server` | listen on 127.0.0.1 (a statement for full-access programs, not a limit) | native | medium |
| `device.port` | read and write the one port the pilot assigns, and publish the values in `[driver]` | driver | high |
| `vehicle.scripts` | offer Lua scripts (`[[scripts]]`) the pilot can install on the flight controller | pack | high |
| `flight.command` | typed flight plans through MavCraft's command gate and supervisor; red **Flies the drone** badge, each drone granted separately, simulators only for now | ui, native | high |
| `logs.read` | read the flight logs on this computer through MavCraft's log reader, without positions | native | medium |
| `vehicle.files` | list and read files on the shown drone while it is disarmed, and propose changes the pilot reviews and makes | native | high |
| `system.full` | run its own program with the user's full rights on this computer; biggest red label, **Full access to this computer**, its own tick at every install and update | native | full |

There is no permission for raw MAVLink, writing parameters without the pilot, arming outside the gate, links, or changing files without the pilot. A driver's port is one the pilot picks, never a drone link.

### Commands

`[[commands]]` put entries in Ctrl+K (`palette`), every map's right-click menu (`map`, with the place clicked) and a vehicle's menu (`vehicle`, with that vehicle). Each shows with your plugin's name. Up to 16.

```toml
service = "service.html"       # optional, needs the service permission

[[commands]]
id = "mark"
name = "Mark this spot"
places = ["palette", "map", "vehicle"]   # empty: palette
keywords = "pin note"                    # extra words Ctrl+K finds it by (120 characters)

[[commands]]
id = "settings"
name = "Open map settings"
open = "drawer:map"                      # a link: no code needed (any kind can do this)
```

A command without `open` sends your code a `command` event:

```js
mavcraft.on("command", (c) => {
  // c.id; c.at = { lat, lon } from a map menu; c.vehicle = sysid from a vehicle menu
});
```

The event goes to the service page when the plugin has one, otherwise to its gadgets shown in the main window. With neither, the pilot is told to show the gadget. A command can do nothing the plugin can't already do: every call is checked against its permissions. See [examples/quick-commands](../examples/quick-commands).

### Proposals

With `params.propose` or `mission.propose` a plugin suggests changes; it never sends them. The pilot gets a card; **Review** puts the values into Parameters, or the mission into Plan, as unsaved edits marked with the plugin's name, and only the pilot's **Write** sends them. See [sdk.md](sdk.md#proposals-paramspropose-missionpropose).

### Replacing a view

A UI plugin can show one of its gadgets full size in place of Fly, Plan, Setup, Params or Tools:

```toml
permissions = ["gadget", "telemetry.read", "ui.replace"]

[[gadgets]]
id = "cockpit"
name = "Big cockpit"

[[replaces]]
view = "fly"                   # fly plan setup params tools, each at most once
gadget = "cockpit"             # one of your [[gadgets]]
name = "Big-number cockpit"    # optional; default: the gadget's name
```

Nothing changes until the pilot presses **Use instead of Fly** on the plugin's page. Then the view shows your page (with `?gadget=cockpit&view=fly`, and `info.view = "fly"`) under a bar MavCraft draws: *Shown by your plugin · Use built-in view*. One click goes back, and that choice is kept for the view. The page gets the same calls as a gadget and keeps its own settings per view. Nothing is replaced in safe start, while the plugin is off, or for an unverified plugin that may not run now. See [examples/simple-cockpit](../examples/simple-cockpit).

### The safety layer

Whatever a theme or a replaced view does, MavCraft draws a thin protected strip at the bottom of the window while a plugin theme is on, a view is shown by a plugin, or a plugin flies. It shows whether a drone is armed, the newest critical alarm or failsafe, which plugin is flying (with **Stop**), **Use built-in view**, and **All plugins off**. Page styles can't reach it, and theme style sheets may not name it (`mc-safety`).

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

Start MavCraft with `--no-plugins` (safe start) to run with every plugin off. **App › Plugins › All plugins off** does the same while it runs.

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

Packing is reproducible: the same files always give the same bytes. Dot files and `node_modules` are left out (and a Rust `target/` folder). A package may hold up to 1,000 files and 25 MB (full-access plugins 160 MB). `pack` also writes `my-plugin.mcplugin.files.json`, the SHA-256 of every file; `mavcraft-plugin files my-plugin` prints the same list.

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

[examples/rain-watch](../examples/rain-watch) uses telemetry, `net.fetch` with one domain, `storage` for the last forecast, `notify` for warnings, gadget settings for the warning lead time, and its own strings in three languages. The other examples are listed under [Kinds of plugins](#kinds-of-plugins).
