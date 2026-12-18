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

### `mavcraft.vehicles()`

Every connected vehicle: `[{ sysid, name, class, firmware, armed, sim, active, lat, lon }]`. `class` is for example `"copter"`, `"plane"`, `"rover"`; `sim` is `true` for simulators; `lat`/`lon` are `null` without a position.

## Network (`net`)

### `mavcraft.net.fetch(url)`

A GET request that MavCraft makes for you, so there is no CORS. The URL must be https and its host must be listed in `[net] domains` in `plugin.toml`. Responses up to 2 MB.

```js
const r = await mavcraft.net.fetch("https://api.open-meteo.com/v1/forecast?latitude=59.9&longitude=10.7");
r.status;        // 200
r.ok;            // true for 2xx
r.contentType;   // "application/json"
await r.json();  // or await r.text()
```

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
| Package | 25 MB, 1,000 files |

## The protocol

The SDK is a thin wrapper around `postMessage`; you never need it directly. A call is `{ mcp: 1, id, call, args }` to `window.parent`, the answer `{ mcp: 1, re: id, ok, value | error }`, and events `{ mcp: 1, ev, data }`. MavCraft identifies your page by its frame, never by what a message claims.
