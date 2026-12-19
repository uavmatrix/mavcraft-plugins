#!/usr/bin/env node
// Build full-access plugins' programs from source.
//
//   node scripts/build-native.mjs --plan [--previous index.json]
//     print the build matrix as JSON: [{ id, runner, targets }] (targets
//     comma-separated) for every
//     listed full-access plugin that isn't already published at its version
//
//   node scripts/build-native.mjs --only <id> --target <rust target>[,<target>...] --out programs
//     fetch <id> at its pinned commit, run `./build.sh <target>` in its
//     folder for each target its plugin.toml lists, and copy each program
//     to programs/<id>/<path in plugin.toml>
//
// Programs are never taken from the author's repository: a commit that
// already has a file at a program's path is refused. build-index.mjs puts
// the built programs into the package (--programs programs). This runs the
// author's build script, so it runs in jobs of its own with a read-only
// token, no secrets, and one plugin per job.
import fs from "node:fs";
import path from "node:path";
import { RUNNERS, ID, arg, args_all, listingIds, nativePrograms, readListing, readPrevious, run, sourceDir } from "./lib.mjs";

const args = process.argv.slice(2);
const previous = readPrevious(arg(args, "--previous", null));

/** The version in plugin.toml, read the same rough way as the programs. */
function versionOf(dir) {
  const m = fs.readFileSync(path.join(dir, "plugin.toml"), "utf8").match(/^\s*version\s*=\s*"([^"]+)"/m);
  return m ? m[1] : null;
}

if (args.includes("--plan")) {
  const matrix = [];
  for (const id of listingIds()) {
    if (!ID.test(id)) continue;
    const listing = readListing(id);
    const dir = sourceDir(id, listing.source);
    const programs = nativePrograms(dir);
    if (!programs) continue;
    // A published version never changes: nothing to build.
    if (previous.has(`${id}@${versionOf(dir)}`)) continue;
    for (const [runner, targets] of Object.entries(RUNNERS)) {
      const want = targets.filter((t) => programs[t]);
      if (want.length) matrix.push({ id, runner, targets: want.join(",") });
    }
  }
  console.log(JSON.stringify(matrix));
  process.exit(0);
}

const id = arg(args, "--only", null);
const targets = args_all(args, "--target").flatMap((t) => t.split(/[\s,]+/)).filter(Boolean);
const out = path.resolve(arg(args, "--out", "programs"));
if (!id || !targets.length) {
  console.error("usage: build-native.mjs --only <id> --target <target>... --out programs");
  process.exit(2);
}
const dir = sourceDir(id, readListing(id).source);
const programs = nativePrograms(dir);
if (!programs) throw new Error(`${id} is not a full-access plugin`);
for (const [t, rel] of Object.entries(programs)) {
  if (fs.existsSync(path.join(dir, rel)))
    throw new Error(`${id}: ${rel} is in the repository; programs are built by the registry from source, never committed`);
}
if (!fs.existsSync(path.join(dir, "build.sh"))) throw new Error(`${id}: needs a build.sh that takes the target (see docs/full-access.md)`);
for (const t of targets) {
  const rel = programs[t];
  if (!rel) continue;
  console.log(`::group::${id}: ./build.sh ${t}`);
  try {
    run("bash", ["./build.sh", t], dir, { stdio: ["ignore", "inherit", "inherit"] });
  } catch {
    console.log("::endgroup::");
    console.error(`FAIL ${id}: ./build.sh ${t} failed (its output is above)`);
    process.exit(1);
  }
  console.log("::endgroup::");
  const built = path.join(dir, rel);
  if (!fs.statSync(built, { throwIfNoEntry: false })?.isFile()) throw new Error(`${id}: build.sh ${t} didn't write ${rel}`);
  const dest = path.join(out, id, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(built, dest);
  fs.chmodSync(dest, 0o755);
  console.log(`built ${id} ${t}: ${rel} (${fs.statSync(dest).size} bytes)`);
}
