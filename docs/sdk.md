# SDK reference (plugin API 1)

MavCraft serves the SDK to every UI plugin at `_sdk/mavcraft.js` and the look at `_sdk/mavcraft.css`. Both are MIT, so plugins under any licence can use them. TypeScript types: [mavcraft.d.ts](https://github.com/uavmatrix/mavcraft/blob/main/packages/plugin-sdk/mavcraft.d.ts).

Every call returns a promise. A call is rejected when the plugin lacks the permission (the error names it), the plugin is turned off, or the arguments are wrong.

## `mavcraft.ready`

Resolves once MavCraft has answered, with:

```js
{
  api: 1,
  plugin: { id, name, version },
  gadget: { id, instance, config } | null,  // which gadget this page is, and its saved settings
  service: false,                           // true on the plugin's service page
  view: null,                               // "fly", "plan", "setup", "params" or "tools" when shown in place of that view
  lang: "en",                               // MavCraft's language
  look: { theme: "dark" | "light", vars: { "--fg": "...", ... } },
  units: { dist: "m", alt: "m", speed: "m/s", vspeed: "m/s", temp: "C" }  // what the pilot wants to see
}
```

`mavcraft.info` is the same object once `ready` has resolved (and is kept up to date by the events below), otherwise `null`.

## Events: `mavcraft.on(name, callback)`

| Event | Data | When |
| --- | --- | --- |
| `look` | `{ theme, vars }` | The pilot changed the theme. The SDK has already applied the new CSS variables. |
| `lang` | `"de"` | The pilot changed MavCraft's language. |
| `config` | your gadget's settings | They changed somewhere else (another window, an imported layout). |
| `command` | `{ id, at, vehicle }` | The pilot picked one of your `[[commands]]`. `at` is `{ lat, lon }` from a map's menu, `vehicle` the system id from a vehicle's menu, otherwise `null`. Goes to the service page if you have one, otherwise to your gadgets in the main window. |
| `job` | a flight job | One of your flight jobs changed (`flight.command`, see [flying.md](flying.md)). |
| `settings` | `{ id: value }` | The pilot changed one of your `[[settings]]` on your plugin's page (see [Settings](#settings)). |

`on` returns a function that removes the listener.

## Telemetry (`telemetry.read`)

### `mavcraft.telemetry.subscribe(fields, callback)`

Sends the active vehicle's values up to 4 times a second while the plugin runs. Returns a function that stops it.

```js
const stop = mavcraft.telemetry.subscribe(["lat", "lon", "armed"], (u) => {
  u.vehicle; // { sysid, name, class, firmware, sim } or null with no drone
  u.values;  // { lat: 59.91, lon: 10.75, armed: false }; null for a value not known
});
```

| Field | Unit / values |
| --- | --- |
| `lat`, `lon` | degrees (WGS84); check `has_position` first |
| `has_position` | `true` once the vehicle reports a position |
| `alt_rel` | metres above home |
| `alt_msl` | metres above mean sea level |
| `heading`, `yaw` | degrees, 0-360 |
| `roll`, `pitch` | degrees |
| `groundspeed`, `airspeed` | m/s |
| `climb` | m/s, up is positive |
| `throttle` | percent |
| `armed` | `true` / `false` |
| `mode` | flight mode name, e.g. `"LOITER"` |
| `battery_voltage` | volts |
| `battery_current` | amps |
| `battery_remaining` | percent |
| `gps_fix` | MAVLink GPS_FIX_TYPE: 0 no GPS, 1 no fix, 2 2D, 3 3D, 4 DGPS, 5 RTK float, 6 RTK fixed |
| `gps_sats`, `gps_hdop` | count, HDOP |
| `press_abs` | hPa |

At most 8 subscriptions per page.

`u.devices` holds the values of running [drivers](drivers.md), keyed `<plugin id>/<value id>` (numbers or text), when there are any.

### `mavcraft.vehicles()`

Every connected vehicle: `[{ sysid, name, class, firmware, armed, sim, active, lat, lon }]`. `class` is for example `"copter"`, `"plane"`, `"rover"`; `sim` is `true` for simulators; `lat`/`lon` are `null` without a position.

## Network (`net`)

### `mavcraft.net.fetch(url, opts)`

A request that MavCraft makes for you, so there is no CORS. The URL must be https and its host must be listed in `[net] domains` in `plugin.toml`. Redirects are not followed. Responses up to 2 MB.

`opts` is optional: `{ method: "GET" | "POST", body, contentType }`. A POST body is a string of at most 64 KB, sent as `application/x-www-form-urlencoded` (the default) or `application/json`. Newer MavCraft only: check `typeof mavcraft.map.view === "function"` (added in the same version) before you rely on POST.

```js
const r = await mavcraft.net.fetch("https://api.open-meteo.com/v1/forecast?latitude=59.9&longitude=10.7");
r.status;        // 200
r.ok;            // true for 2xx
r.contentType;   // "application/json"
await r.json();  // or await r.text()
```

```js
const r = await mavcraft.net.fetch("https://example.com/search", { method: "POST", body: "q=ENOR" });
```

## Where the map looks (`map.view`)

`await mavcraft.map.view()` gives `{ lat, lon, zoom, bounds }` for the middle of the main map, or `null` before a map has shown. Needs `map.layer`. Use it to work around where the pilot is looking when the drone has no position.

## Storage (`storage`)

- `mavcraft.storage.get()` resolves with the plugin's saved object (`{}` at first).
- `mavcraft.storage.set(value)` saves a JSON object of up to 256 KB, replacing the last one.

One object per plugin, shared by all its gadgets, kept until the plugin is removed.

## Pop-ups (`notify`)

`mavcraft.notify(text, level)` shows a short message in MavCraft, prefixed with your plugin's name, and adds it to the Messages list. `level` is `"info"`, `"ok"`, `"warn"` or `"error"`. Up to 200 characters, at most 6 a minute.

## Gadget settings (`gadget`)

- `mavcraft.gadget.config()` resolves with this gadget's settings.
- `mavcraft.gadget.setConfig(value)` saves them (JSON, up to 8 KB).

Settings belong to one gadget on the map and are saved with the pilot's layout, so two copies of your gadget can be set up differently. Use `storage` for data shared by the whole plugin.

## Settings

Values the pilot sets on your plugin's page, declared in `plugin.toml`. MavCraft draws the form, checks each value against the declaration and keeps it; you read them, no permission needed.

```toml
[[settings]]
id = "refresh"                 # lower case, digits and -; the key you read
kind = "number"                # toggle, number, text, choice
name = "Refresh every"         # 1 to 60 characters
help = "How often to fetch."   # optional, at most 200 characters
default = 30                   # optional: off, min or 0, "" and the first choice
min = 10                       # number: optional range
max = 600
integer = true                 # number: whole numbers only
unit = "s"                     # number: optional, shown after the field

[[settings]]
id = "mode"
kind = "choice"
name = "Mode"
choices = [{ id = "fast", name = "Fast" }, { id = "safe", name = "Careful" }]

[[settings]]
id = "callsign"
kind = "text"
name = "Call sign"
max_len = 40                   # text: default 200, at most 1000; one line

[i18n.nb]
settings = { refresh = "Oppdater hvert", mode = "Modus", "mode.safe" = "Forsiktig" }
settings_help = { refresh = "Hvor ofte den henter." }
```

- `mavcraft.settings.get()` resolves with `{ id: value }`: the pilot's values, defaults for the rest.
- `mavcraft.on("settings", values => ...)` follows changes.

At most 32 settings, 16 choices each. UI and full-access plugins can have them. A setting is shown on the page and kept in a plain file, so never use one for a secret. `[[adds]]` and `[[commands]]` can link to them with `open = "settings"`. Needs a MavCraft with host API revision 2.

## Service page (`service`)

`service = "service.html"` in `plugin.toml` (with the `service` permission) runs that page with no window in MavCraft's main window while the plugin is on. It gets the same calls as a gadget, and `info.service` is `true`. Use it to watch telemetry and answer your commands without a gadget shown. Keep it light: it runs the whole time.

## Proposals (`params.propose`, `mission.propose`)

A plugin never writes parameters or missions. It proposes; the pilot gets a card, **Review** puts the change into Parameters or Plan as unsaved edits marked with the plugin's name, and only the pilot's **Write** sends it.

```js
// The shown vehicle's parameters; null for one it doesn't have. Up to 256 names.
const v = await mavcraft.params.get(["RTL_ALT", "RTL_ALT_M"]);
// 1 to 64 parameters, numbers only, each one the vehicle has; a note up to 300 characters.
await mavcraft.params.propose({ RTL_ALT_M: 30 }, "Return higher over the trees"); // { id, changes }

// The plan in Plan: [{ command, frame, lat, lon, alt, params }]
const plan = await mavcraft.mission.get();
// 1 to 500 items; command is the MAV_CMD number; frame 0 sea level, 3 above home (default), 10 above terrain.
await mavcraft.mission.propose(
  [{ command: 22, lat: 59.91, lon: 10.75, alt: 20 }, { command: 16, lat: 59.92, lon: 10.75, alt: 30 }],
  "Survey start",
); // { id, items }
```

ArduPilot 4.7 renamed many parameters (`RTL_ALT` in cm became `RTL_ALT_M` in metres). Ask for both names and use the one that isn't `null`.

## Flying (`flight.command`)

`mavcraft.flight.vehicles()`, `.run(plan)`, `.job(id)` and `.abort(id)` send typed plans through MavCraft's command gate and supervisor, on drones the pilot granted, simulators only for now. See [flying.md](flying.md).

## Strings: `mavcraft.t(table, key, vars)`

Picks a string for MavCraft's language from your own table, falling back to the language without region (`zh` for `zh-Hans`), then English, then the key. `{name}` placeholders are filled from `vars`.

```js
const S = { en: { rain: "Rain in {min} min" }, nb: { rain: "Regn om {min} min" } };
mavcraft.t(S, "rain", { min: 20 });
```

## The look: `_sdk/mavcraft.css`

| CSS variable | Use |
| --- | --- |
| `--bg`, `--panel`, `--raised` | backgrounds, darkest to lightest |
| `--line` | borders |
| `--fg`, `--muted`, `--dim` | text, strongest to weakest |
| `--primary` | UAVmatrix orange, for one thing that matters |
| `--ok`, `--warn`, `--bad` | green, amber, red states |
| `--font` | MavCraft's font |

| Class | Use |
| --- | --- |
| `mc-title` | small upper-case heading |
| `mc-num` | numbers in tabular figures |
| `mc-dim`, `mc-muted` | secondary text |
| `mc-chip` | small rounded label or toggle button |
| `mc-btn` | button |

The page background is transparent, so the gadget's own panel and opacity show through.

## Limits

| | |
| --- | --- |
| Messages from a page | 60 a second |
| Telemetry rate | 4 a second |
| Subscriptions | 8 per page |
| `net.fetch` response | 2 MB |
| `storage` | 256 KB |
| Gadget settings | 8 KB |
| Pop-ups | 6 a minute, 200 characters |
| Parameter proposal | 1 to 64 parameters, note 300 characters |
| Mission proposal | 1 to 500 items |
| Flight plan | 32 KB |
| Package | 25 MB, 1,000 files |

## The protocol

The SDK is a thin wrapper around `postMessage`; you never need it directly. A call is `{ mcp: 1, id, call, args }` to `window.parent`, the answer `{ mcp: 1, re: id, ok, value | error }`, and events `{ mcp: 1, ev, data }`. MavCraft identifies your page by its frame, never by what a message claims.
