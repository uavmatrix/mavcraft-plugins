# Orbit here

An example **flying plugin**: a gadget whose **Orbit here** button orbits
the shown drone around where it is, 30 m out, for a minute, then holds.
It works on PX4 copters: ArduPilot copters have no orbit command.

It asks for `flight.command`. That does not give it the drone. It sends a
typed plan (orbit, then hold) to MavCraft's **command gate**, the same one
the Agent MCP uses. The gate checks the drone, the pilot's grant and the
limits, the supervisor flies it, and the pilot can take over at any time
(mode change, sticks, Return, or **Stop**).

| File | What it shows you |
| --- | --- |
| `plugin.toml` | `flight.command` and `vehicles = ["copter"]` |
| `main.js` | `flight.vehicles` (`level`, `intents_now`), `flight.run`, `flight.abort`, the `job` event, refusals |

## Try it

1. Start a **PX4** copter from the Simulator drawer. **Simulators only**:
   in this version every real drone is refused.
2. **Plugins › Load from folder…** and pick this folder. It carries a red
   **Flies the drone** badge.
3. Add **Orbit here** from the Fly view's **Gadget** menu. It says the
   drone is *not allowed*.
4. On the plugin's page, under **Flight access**, set the simulator to
   **Ask each job**.
5. Take off in the simulator, then press **Orbit here**. Approve the job in
   the top bar. Press **Stop** (in the gadget, the top bar or the safety
   strip) to make the drone hold.
6. **Revoke** on the plugin's page stops its jobs and takes the grant back.
