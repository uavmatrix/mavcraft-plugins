#!/usr/bin/env node
// Build every listed plugin from its source and write the registry list.
//
//   node scripts/build-index.mjs --out dist [--only <id>...] [--base-url URL]
//        [--previous index.json] [--programs DIR] [--publish]
//
// For each plugins/<id>/listing.json: get the source at its pinned commit
// (or this repository's own checkout for "repo": "self"), check it with
// `mavcraft-plugin check`, pack it with `mavcraft-plugin pack` (reproducible
// zip), and add it to dist/index.json with its download URL, size, SHA-256
// and the SHA-256 of every file in it (`files`, so the signature covers each
// file). Packages go to dist/<id>-<version>.mcplugin. Signing is a separate
// step (publish.yml), so this runs the same on pull requests and on main.
//
// With --previous (the list published now), a plugin whose version and
// package are unchanged keeps its published date and commit. A full-access
// plugin already published at its version is kept as it is, without a
// rebuild: its programs can't be rebuilt to the same bytes.
//
// With --publish, one plugin that can't be built (its author's repository
// is gone, the commit was force-pushed away, a tool change) never stops the
// list: a plugin that is published already keeps its published entry, and
// a new one is left out, each with a warning. Otherwise a single broken
// listing would also hold back every other update, and blocked.json, the
// emergency switch that turns a harmful plugin off. Blocked plugins aren't
// built at all on publish. Pull request checks stay strict.
//
// Full-access plugins (kind = "native" with [native] program): their
// programs come from --programs DIR (DIR/<id>/<path>, built from source by
// build-native.mjs); the author's commit may not hold them. Their code must
// be open source. With --publish, one that a maintainer hasn't reviewed is
// left out of the list (MavCraft would refuse to install it).
//
// Needs the mavcraft-plugin CLI on PATH, or MAVCRAFT_PLUGIN=/path/to/it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CLOSED_LICENCES,
  ID,
  latestPublished,
  MAX_PACKAGE,
  arg,
  args_all,
  cli,
  listingIds,
  nativePrograms,
  readListing,
  readPrevious,
  root,
  run,
  sourceDir,
} from "./lib.mjs";

const args = process.argv.slice(2);
const only = args_all(args, "--only");
const out = path.resolve(arg(args, "--out", "dist"));
const registry = process.env.GITHUB_REPOSITORY || "uavmatrix/mavcraft-plugins";
const baseUrl = arg(args, "--base-url", `https://github.com/${registry}/releases/download`);
const programsDir = arg(args, "--programs", null);
const publish = args.includes("--publish");
const previous = readPrevious(arg(args, "--previous", null));

/** Copy the registry-built programs into a full-access plugin's source. */
function addPrograms(id, dir, programs) {
  for (const [target, rel] of Object.entries(programs)) {
    const dest = path.join(dir, rel);
    if (fs.existsSync(dest))
      throw new Error(`${id}: ${rel} is in the repository; programs are built by the registry from source, never committed`);
    const built = programsDir && path.join(programsDir, id, rel);
    if (!built || !fs.existsSync(built))
      throw new Error(`${id}: no program built for ${target} (run scripts/build-native.mjs, then pass --programs)`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(built, dest);
    fs.chmodSync(dest, 0o755);
  }
}

const blocked = JSON.parse(fs.readFileSync(path.join(root, "blocked.json"), "utf8")).blocked ?? [];

fs.mkdirSync(out, { recursive: true });
const plugins = [];
const problems = [];
const warnings = [];
for (const id of listingIds()) {
  if (only.length && !only.includes(id)) continue;
  if (publish && blocked.includes(id)) {
    console.warn(`skip ${id}: blocked`);
    continue;
  }
  try {
    if (!ID.test(id)) throw new Error(`folder name ${id} is not a plugin id`);
    const listing = readListing(id);
    if (!["official", "community"].includes(listing.section)) throw new Error(`${id}: section must be "official" or "community"`);
    if (listing.section === "official" && listing.source?.repo !== "self" && !String(listing.source?.repo).startsWith("uavmatrix/"))
      throw new Error(`${id}: only UAVmatrix's own plugins are "official"`);
    const self = listing.source?.repo === "self";
    let dir = sourceDir(id, listing.source);
    const programs = nativePrograms(dir);
    // A full-access plugin in this repository is packed from a copy, so the
    // built programs never land in the working tree. Build output and
    // programs already there are left out (Git ignores them anyway).
    if (programs && self) {
      const copy = fs.mkdtempSync(path.join(os.tmpdir(), "mcplugin-self-"));
      const skip = new Set(["target", "node_modules"].map((d) => path.join(dir, d)));
      for (const rel of Object.values(programs)) skip.add(path.join(dir, rel));
      fs.cpSync(dir, copy, { recursive: true, filter: (src) => !skip.has(src) });
      dir = copy;
    }

    if (programs) {
      const version = fs.readFileSync(path.join(dir, "plugin.toml"), "utf8").match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
      const before = previous.get(`${id}@${version}`);
      if (before) {
        if (!self && before.commit !== listing.source.commit)
          throw new Error(`${id}: ${version} is already published from another commit; raise version in plugin.toml`);
        if (publish && !listing.reviewed) {
          console.warn(`skip ${id} ${version}: full-access plugins are listed only once a maintainer has reviewed them`);
          continue;
        }
        plugins.push({ ...before, section: listing.section, reviewed: !!listing.reviewed });
        console.log(`same ${id} ${version}  (full access, already published)`);
        continue;
      }
      addPrograms(id, dir, programs);
    }

    const manifest = JSON.parse(run(cli, ["manifest", dir]));
    if (manifest.id !== id) throw new Error(`${id}: plugin.toml says id = "${manifest.id}"`);
    const fullAccess = manifest.permissions.includes("system.full");
    if (fullAccess) {
      if (!programs) throw new Error(`${id}: couldn't read [native] program from plugin.toml`);
      if (!manifest.source) throw new Error(`${id}: a full-access plugin must give source`);
      if (CLOSED_LICENCES.test(manifest.license)) throw new Error(`${id}: a full-access plugin must be open source (license = "${manifest.license}")`);
      if (publish && !listing.reviewed) {
        console.warn(`skip ${id} ${manifest.version}: full-access plugins are listed only once a maintainer has reviewed them`);
        continue;
      }
    }
    const file = `${id}-${manifest.version}.mcplugin`;
    const [sha256, size] = run(cli, ["pack", dir, path.join(out, file)]).split(/\s+/);
    const max = manifest.kind === "native" ? MAX_PACKAGE.native : MAX_PACKAGE.other;
    if (Number(size) > max) throw new Error(`${id}: package is larger than ${max >> 20} MB`);
    const files = JSON.parse(fs.readFileSync(path.join(out, `${file}.files.json`), "utf8"));
    if (fullAccess && !Object.keys(files).length) throw new Error(`${id}: no file list`);
    const before = previous.get(`${id}@${manifest.version}`);
    const same = before && before.package?.sha256 === sha256;
    const commit = same ? before.commit : self ? process.env.GITHUB_SHA || null : listing.source.commit;
    plugins.push({
      section: listing.section,
      reviewed: !!listing.reviewed,
      manifest,
      package: { url: `${baseUrl}/${id}-v${manifest.version}/${file}`, sha256, size: Number(size), files },
      commit,
      published: same ? before.published : new Date().toISOString(),
    });
    const kind = fullAccess ? "full access" : manifest.kind;
    console.log(`ok   ${id} ${manifest.version}  ${kind}  ${manifest.permissions.join(", ") || "no permissions"}  ${size} bytes`);
  } catch (e) {
    const why = String(e.message || e);
    const before = publish ? latestPublished(previous, id) : null;
    if (publish) {
      // Kept as published (its package is in its release already), or left
      // out if it never was: the rest of the list and the block list go out.
      if (before) plugins.push(before);
      const what = before ? `kept the published ${before.manifest.version}` : "left out";
      warnings.push(`${id}: ${why} (${what})`);
      console.warn(`WARN ${id}: ${why}; ${what}`);
    } else {
      problems.push(why);
      console.error(`FAIL ${id}: ${why}`);
    }
  }
}
const index = { format: 1, generated: new Date().toISOString(), plugins, blocked };
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`\n${plugins.length} plugin(s) in ${path.join(out, "index.json")}`);
// publish.yml fails the run after the list is out, so a maintainer sees it.
if (warnings.length) fs.writeFileSync(path.join(out, "not-rebuilt.txt"), warnings.join("\n") + "\n");
if (warnings.length && process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Not rebuilt\n\n${warnings.map((w) => `- ${w}`).join("\n")}\n`);
if (problems.length) {
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
