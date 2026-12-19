# Field pack

An example **pack**: data that MavCraft uses itself. Nothing of the pack's
own runs in the app, so it is the safest kind of plugin to write and to
install.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | `kind = "pack"`, the two permissions a pack can ask for (`net`, `vehicle.scripts`), and one of each content type |
| `themes/night-field.css` | A theme style sheet: restyles the whole app on top of the theme's colours |
| `hud/big-numbers.json` | A HUD layout, exported from MavCraft's HUD layout editor |
| `layers/field-zones.geojson` | A map layer: a field, a line not to cross and the pilot box, with [simplestyle](https://github.com/mapbox/simplestyle-spec) colours |
| `scripts/battery_report.lua` | An ArduPilot Lua script the pilot can install on the drone |

The `sea-marks` layer shows map tiles from OpenSeaMap; that is why the pack
asks for `net` with `tiles.openseamap.org` as its only host.

## Try it

1. In MavCraft, open **Plugins › Load from folder…** and pick this folder.
   It shows as **Unverified**.
2. Open its page in Plugins. Everything it adds is listed with a button:
   - **Night field**: press **Use**. The app turns dark red with square
     buttons. **App › Appearance › Plugin theme** switches it too. A thin
     safety strip stays at the bottom while a plugin theme is on.
   - **Big numbers**: press **Use on HUD**. Height and speed get bigger on
     the copter HUD. **Reset** in the HUD layout editor brings the default
     back.
   - **Field zones** and **Sea marks**: turn them on under
     **Map › Plugin layers**. The zones are in Oslo (59.91 N, 10.75 E):
     move the map there to see them.
   - **Field checks**: press **Add to preflight**. The items become your own
     and stay if you remove the pack.
   - **Battery report**: press **Install on drone** with a simulator
     connected and disarmed. It needs ArduPilot with `SCR_ENABLE = 1`.
3. Turn the plugin off, or start MavCraft with `--no-plugins`: the plain look
   comes back.

See [docs/packs.md](../../docs/packs.md) for every key.
