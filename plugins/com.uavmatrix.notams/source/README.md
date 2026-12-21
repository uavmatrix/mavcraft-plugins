# NOTAMs

A MavCraft plugin by UAVmatrix. It fetches NOTAMs around the drone or the
planned mission and puts them where the pilot already looks:

- **Every map** (2D, 3D, pop-out): areas coloured by kind, red when they
  block a flight, dashed when not in force now. Click one for its card
  (limits, times, full text, source).
- **Plan**: the airspace check lists the NOTAMs the route crosses, with the
  heights and times of the flight checked against each one. Write to the
  drone still works; it warns once.
- **Preflight**: one automatic row, red when something blocks the route,
  grey when the data is old or could not be fetched.
- **A gadget**: a list with filters (restricted, drones, warnings,
  obstacles, aerodromes), a 24-hour time strip and a time bar per NOTAM.

Planning aid only. Always check the official AIP and NOTAMs before you fly.

## Sources

| Source | Where | Setting |
| --- | --- | --- |
| [ICAO API Data Service](https://applications.icao.int/dataservices/) | Worldwide | Your own API key (kept in the system keychain) and the locations to ask for (FIRs or aerodromes, such as `ENOR, ENGM`) |
| [NATS PIB](https://pibs.nats.co.uk/) | United Kingdom | On by default near the UK, no key |

The ICAO API gives 100 free calls; after that its own plans apply. The
plugin asks again when the settings change, when the drone or plan moves
more than half the search radius, and every 60 minutes by default.

## Files

| File | What it does |
| --- | --- |
| `plugin.toml` | Permissions, the two network hosts, the gadget, the live map layer, settings, translations |
| `notam.js` | Parsing (Q-line, items A–G, coordinates, circles, polygons, heights), the sources' formats, the route check and the map shapes; no MavCraft in it |
| `service.js` | The background page: fetches, draws the map layer, reports Plan findings and the Preflight row, keeps the list for the gadget |
| `main.js` | The gadget |
| `strings.js` | The plugin's own text in MavCraft's 26 languages |

`node --test notam.test.js` runs the parser and route check tests.

## Not yet

Item D schedules (the whole B–C window counts), FAA TFRs and the FAA NOTAM
API, and drawing areas as 3D volumes (they are draped on the ground).
