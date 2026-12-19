// Runs with no window while the plugin is on. Each command the pilot picks
// arrives as a "command" event: c.at = { lat, lon } from a map menu.
const mc = window.mavcraft;

mc.on("command", (c) => {
  if (c.id !== "where") return;
  const text = c.at ? `${c.at.lat.toFixed(5)}, ${c.at.lon.toFixed(5)}` : "Pick it from the map's menu to get a place";
  mc.notify(text, "info");
});
