# Quick commands

An example **UI plugin** that adds commands and answers them with a
**service page**, a page with no window that runs while the plugin is on.

| File | What it shows you |
| --- | --- |
| `plugin.toml` | `[[commands]]` in Ctrl+K (`palette`), the map menu (`map`) and the vehicle menu (`vehicle`); a command that is only a link (`open = "drawer:map"`); `service = "service.html"` |
| `service.js` | `mavcraft.on("command")`, `params.get` and `params.propose`, `mission.propose`, `notify` |
| `index.html` | The plugin's page (it has no gadget) |

Nothing here changes the drone by itself. A proposal is a card for the pilot:
**Review** puts the values into Parameters, or the mission into Plan, as
unsaved edits marked with the plugin's name. Only the pilot's **Write** sends
them.

## Try it

1. Start a simulator from the Simulator drawer, or Demo mode.
2. **Plugins › Load from folder…** and pick this folder. Agree to its
   permissions.
3. Press **Ctrl+K** and type `return`: pick **Propose a higher return
   altitude**. A card appears. Press **Review**, look at the change in
   Parameters, then **Write** it or drop it.
4. Right-click the map: pick **Propose a survey box here**. Review it in
   Plan.
5. Right-click a drone, or press Ctrl+K: **Say where this is**.
6. **Open map settings** is a plain link: it needs no code.

Commands are also listed on the plugin's page, with a Run button for the
Ctrl+K ones.
