# Rain watch

An example MavCraft plugin. A Fly view gadget that shows rain in the next two
hours where the drone is, in 15-minute steps, and warns once per shower
before it reaches the drone while it is armed. MavCraft's own weather card
shows hourly forecasts; this uses Open-Meteo's 15-minute forecast.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | Permissions, the one network host, the gadget, translations of the store text |
| `index.html` | Loading the SDK and look MavCraft serves at `_sdk/` |
| `main.js` | `mavcraft.ready`, telemetry, `net.fetch`, `storage`, `notify`, gadget settings, the plugin's own strings |
| `rain.js` | The logic, with no MavCraft in it, so it can be tested (`node --test rain.test.js`) |

Click the "Warn 30 min ahead" chip to change how early it warns (15, 30, 45
or 60 minutes); the choice is saved with the gadget.

Forecast data: [Open-Meteo](https://open-meteo.com/), CC BY 4.0. Free for
non-commercial use; commercial use needs an Open-Meteo plan.
