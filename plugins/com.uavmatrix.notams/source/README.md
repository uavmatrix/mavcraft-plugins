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
| [FAA NOTAM Search](https://notams.aim.faa.gov/notamSearch/) | Worldwide, by ICAO location (aerodromes and FIRs) | On by default, free, no key |
| [NATS PIB](https://pibs.nats.co.uk/) | United Kingdom | On by default near the UK, free, no key |

ICAO's API Data Service 2.0 no longer offers NOTAMs, so the ICAO key
setting is gone (0.2.0).

## Where it looks

The plugin looks around the plan's start, else the drone, else the middle
of the map, so it works without a GPS fix. With **Nearby automatically**
(the default) it asks for the aerodromes within the search distance
(bigger ones first, at least the nearest one) and learns their FIR from
the Q-lines of their NOTAMs, then asks for the FIR too (FIR-wide NOTAMs
hold most restrictions and drone areas). The chip at the gadget's top
right shows the locations and opens a picker: search aerodromes by name,
town or code (OurAirports' list, public domain), or add any four-letter
code such as a FIR. Extra codes can also be typed on the plugin's page.

It asks again when the settings or picks change, every 60 minutes by
default, and when the place moves more than half the search distance
(at most every 5 minutes). Needs MavCraft with POST in `net.fetch` and
`map.view` (plugin host revision 2); older MavCraft shows "Update MavCraft".

## Files

| File | What it does |
| --- | --- |
| `plugin.toml` | Permissions, the two network hosts (notams.aim.faa.gov, pibs.nats.co.uk), the gadget, the live map layer, settings, translations |
| `notam.js` | Parsing (Q-line, items A–G, coordinates, circles, polygons, heights), the sources' formats, aerodrome search, the route check and the map shapes; no MavCraft in it |
| `aerodromes.js` | Aerodromes with an ICAO code (OurAirports, public domain), made by `../tools/aerodromes.py` |
| `service.js` | The background page: fetches, draws the map layer, reports Plan findings and the Preflight row, keeps the list for the gadget |
| `main.js` | The gadget: the list, its empty states and the location picker |
| `strings.js` | The plugin's own text in MavCraft's 26 languages |

`node --test notam.test.js` runs the parser and route check tests.

## Not yet

Item D schedules (the whole B–C window counts), FAA TFRs, paid sources
with a key (such as Notamify), and drawing areas as 3D volumes (they are draped on the ground).
