#!/usr/bin/env node
// Build every listed plugin from its source and write the registry list.
//
//   node scripts/build-index.mjs --out dist [--only <id>...] [--base-url URL] [--previous index.json]
//
// For each plugins/<id>/listing.json: get the source at its pinned commit
// (or this repository's own checkout for "repo": "self"), check it with
// `mavcraft-plugin check`, pack it with `mavcraft-plugin pack` (reproducible
// zip), and add it to dist/index.json with its download URL, size and
// SHA-256. Packages go to dist/<id>-<version>.mcplugin. Signing is a separate
// step (publish.yml), so this runs the same on pull requests and on main.
// With --previous (the list published now), a plugin whose version and
// package are unchanged keeps its published date and commit.
//
// Needs the mavcraft-plugin CLI on PATH, or MAVCRAFT_PLUGIN=/path/to/it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const only = args.flatMap((a, i) => (args[i - 1] === "--only" ? [a] : []));
const out = path.resolve(opt("--out", "dist"));
const registry = process.env.GITHUB_REPOSITORY || "uavmatrix/mavcraft-plugins";
const baseUrl = opt("--base-url", `https://github.com/${registry}/releases/download`);
const cli = process.env.MAVCRAFT_PLUGIN || "mavcraft-plugin";
const ID = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function run(cmd, argv, cwd) {
  return execFileSync(cmd, argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
}

function sourceDir(id, src) {
  if (!src || typeof src.path !== "string") throw new Error(`${id}: listing.json needs source.path`);
  const rel = src.path.replace(/^\/+/, "");
  if (rel.split("/").some((p) => p === ".." || p === "")) throw new Error(`${id}: bad source.path`);
  if (src.repo === "self") {
    if (src.commit !== "self") throw new Error(`${id}: a plugin in this repository uses "commit": "self"`);
    return path.join(root, rel);
  }
  if (!REPO.test(src.repo || "")) throw new Error(`${id}: source.repo must be owner/name on GitHub`);
  if (!SHA.test(src.commit || "")) throw new Error(`${id}: source.commit must be a full 40-character commit SHA`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcplugin-src-"));
  run("git", ["init", "-q"], dir);
  run("git", ["fetch", "-q", "--depth", "1", `https://github.com/${src.repo}`, src.commit], dir);
  run("git", ["checkout", "-q", "FETCH_HEAD"], dir);
  return path.join(dir, rel);
}

const previousFile = opt("--previous", null);
const previous = new Map(
  (previousFile && fs.existsSync(previousFile) ? JSON.parse(fs.readFileSync(previousFile, "utf8")).plugins ?? [] : []).map((p) => [
    `${p.manifest?.id}@${p.manifest?.version}`,
    p,
  ]),
);

fs.mkdirSync(out, { recursive: true });
const ids = fs
  .readdirSync(path.join(root, "plugins"))
  .filter((d) => fs.existsSync(path.join(root, "plugins", d, "listing.json")))
  .sort();
const plugins = [];
const problems = [];
for (const id of ids) {
  if (only.length && !only.includes(id)) continue;
  try {
    if (!ID.test(id)) throw new Error(`folder name ${id} is not a plugin id`);
    const listing = JSON.parse(fs.readFileSync(path.join(root, "plugins", id, "listing.json"), "utf8"));
    if (!["official", "community"].includes(listing.section)) throw new Error(`${id}: section must be "official" or "community"`);
    if (listing.section === "official" && listing.source?.repo !== "self" && !String(listing.source?.repo).startsWith("uavmatrix/"))
      throw new Error(`${id}: only UAVmatrix's own plugins are "official"`);
    const dir = sourceDir(id, listing.source);
    const manifest = JSON.parse(run(cli, ["manifest", dir]));
    if (manifest.id !== id) throw new Error(`${id}: plugin.toml says id = "${manifest.id}"`);
    const file = `${id}-${manifest.version}.mcplugin`;
    const [sha256, size] = run(cli, ["pack", dir, path.join(out, file)]).split(/\s+/);
    if (Number(size) > 25 * 1024 * 1024) throw new Error(`${id}: package is larger than 25 MB`);
    const before = previous.get(`${id}@${manifest.version}`);
    const same = before && before.package?.sha256 === sha256;
    const commit = same ? before.commit : listing.source.repo === "self" ? process.env.GITHUB_SHA || null : listing.source.commit;
    plugins.push({
      section: listing.section,
      reviewed: !!listing.reviewed,
      manifest,
      package: { url: `${baseUrl}/${id}-v${manifest.version}/${file}`, sha256, size: Number(size) },
      commit,
      published: same ? before.published : new Date().toISOString(),
    });
    console.log(`ok   ${id} ${manifest.version}  ${manifest.permissions.join(", ") || "no permissions"}  ${size} bytes`);
  } catch (e) {
    problems.push(String(e.message || e));
    console.error(`FAIL ${id}: ${e.message || e}`);
  }
}
const blocked = JSON.parse(fs.readFileSync(path.join(root, "blocked.json"), "utf8")).blocked ?? [];
const index = { format: 1, generated: new Date().toISOString(), plugins, blocked };
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`\n${plugins.length} plugin(s) in ${path.join(out, "index.json")}`);
if (problems.length) {
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
