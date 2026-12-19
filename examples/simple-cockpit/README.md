# Simple cockpit

An example **UI plugin** that can stand in for the Fly view. Its gadget shows
height, speed, battery, GPS and mode in big numbers, in the pilot's units.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | The `ui.replace` permission and `[[replaces]]`: which view, which gadget |
| `main.js` | Telemetry, the pilot's units (`info.units`), and `info.view`, which is `"fly"` when the page is shown in place of the Fly view |
| `style.css` | The SDK's colour variables, so it follows the pilot's theme |

## Try it

1. Start a simulator, or Demo mode.
2. **Plugins › Load from folder…** and pick this folder.
3. Add it as a gadget from the Fly view's **Gadget** menu: it works as a
   normal gadget.
4. On the plugin's page, press **Use instead of Fly**. The Fly view now shows
   the cockpit full size, under a bar that says *Shown by Simple cockpit ·
   Use built-in view*. The safety strip at the bottom still shows if the
   drone is armed, alarms, and **All plugins off**.
5. Press **Use built-in view** to go back. MavCraft remembers the choice for
   the view.

Nothing is replaced until the pilot turns it on, in safe start
(`--no-plugins`), or while the plugin is off.
