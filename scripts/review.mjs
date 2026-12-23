#!/usr/bin/env node
// Who has to look at a listing before it merges.
//
//   node scripts/review.mjs --index dist/index.json --previous published.json --changed <id>... [--deleted <id>...]
//
// Prints one line per changed plugin and writes dist/review.json:
//   { auto: true|false, plugins: [{ id, auto, reasons }] }
//
// A pack may be merged by the auto-merge workflow once Check is green. A
// maintainer has to review everything else:
// - code: ui plugins, drivers and full-access plugins;
// - Lua scripts for the drone (vehicle.scripts), even in a pack, and changes
//   to its files (vehicle.files);
// - a permission the published version didn't have;
// - flight.command, device.port, ui.replace and system.full, always;
// - official listings, and deleting a listing.
import fs from "node:fs";
import path from "node:path";
import { arg, args_all, latestPublished, readPrevious } from "./lib.mjs";

const args = process.argv.slice(2);
const indexFile = arg(args, "--index", "dist/index.json");
const index = JSON.parse(fs.readFileSync(indexFile, "utf8"));
const previous = readPrevious(arg(args, "--previous", null));
const changed = args_all(args, "--changed");
const deleted = args_all(args, "--deleted");
const ALWAYS = ["flight.command", "device.port", "ui.replace", "system.full", "vehicle.scripts", "vehicle.files"];

const result = [];
for (const id of deleted) result.push({ id, auto: false, reasons: ["removes a listing"] });
for (const id of changed) {
  const reasons = [];
  const now = index.plugins.filter((p) => p.manifest.id === id).at(-1);
  if (!now) {
    result.push({ id, auto: false, reasons: ["not in the built list"] });
    continue;
  }
  const m = now.manifest;
  if (now.section !== "community") reasons.push(`section "${now.section}"`);
  if (m.kind !== "pack") reasons.push(m.permissions.includes("system.full") ? "full-access program" : `code (${m.kind} plugin)`);
  for (const p of m.permissions) if (ALWAYS.includes(p)) reasons.push(`asks for ${p}`);
  const before = latestPublished(previous, id);
  if (before) {
    const had = new Set(before.manifest.permissions);
    for (const p of m.permissions) if (!had.has(p)) reasons.push(`new permission ${p} (published ${before.manifest.version} didn't have it)`);
    if (before.manifest.kind !== m.kind) reasons.push(`kind changed from ${before.manifest.kind}`);
  }
  result.push({ id, auto: reasons.length === 0, reasons: [...new Set(reasons)] });
}

const auto = result.length > 0 && result.every((r) => r.auto);
const lines = result.map((r) => (r.auto ? `auto  ${r.id}: a pack, merges when Check is green` : `maint ${r.id}: needs a maintainer (${r.reasons.join("; ")})`));
for (const l of lines) console.log(l);
fs.writeFileSync(path.join(path.dirname(indexFile), "review.json"), JSON.stringify({ auto, plugins: result }, null, 2) + "\n");
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Review\n\n${result.length ? result.map((r) => `- **${r.id}**: ${r.auto ? "pack; merges by itself when Check is green" : `needs a maintainer: ${r.reasons.join("; ")}`}`).join("\n") : "No listing changed."}\n`,
  );
}
