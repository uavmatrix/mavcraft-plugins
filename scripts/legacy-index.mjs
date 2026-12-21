#!/usr/bin/env node
// The plugin list for MavCraft builds from before index-v2.json.
//
//   node scripts/legacy-index.mjs dist/index-v2.json dist/index.json
//
// Those builds read index.json and refuse the WHOLE list when one entry has
// a field or permission they don't know. So index.json holds only the
// entries they can read; index-v2.json holds every entry (newer MavCraft
// reads each entry on its own and skips one it can't read). The block list
// goes into both. Add here whatever a new host feature adds to manifests.
import fs from "node:fs";

/** Permissions MavCraft knew before index-v2.json. */
const OLD_PERMISSIONS = new Set([
  "telemetry.read", "gadget", "notify", "storage", "net", "service", "params.propose", "mission.propose",
  "ui.replace", "local.server", "device.port", "vehicle.scripts", "flight.command", "system.full",
]);
/** Setting kinds it knew. */
const OLD_SETTING_KINDS = new Set(["toggle", "number", "text", "choice"]);

/** Why an older MavCraft can't read this entry, or null when it can. */
export function newerThanLegacy(entry) {
  const m = entry.manifest ?? {};
  const perm = (m.permissions ?? []).find((p) => !OLD_PERMISSIONS.has(p));
  if (perm) return `permission ${perm}`;
  if ((m.map_layers ?? []).some((l) => l.live)) return "a live map layer";
  if ((m.settings ?? []).some((s) => !OLD_SETTING_KINDS.has(s.kind))) return "a secret setting";
  if ((m.voices ?? []).length) return "a recorded voice";
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) {
    console.error("usage: legacy-index.mjs <index-v2.json> <index.json>");
    process.exit(2);
  }
  const full = JSON.parse(fs.readFileSync(from, "utf8"));
  const plugins = full.plugins.filter((e) => {
    const why = newerThanLegacy(e);
    if (why) console.log(`index.json leaves out ${e.manifest.id} ${e.manifest.version}: ${why}`);
    return !why;
  });
  fs.writeFileSync(to, JSON.stringify({ ...full, plugins }, null, 2) + "\n");
  console.log(`${plugins.length} of ${full.plugins.length} plugin(s) in ${to}`);
}
