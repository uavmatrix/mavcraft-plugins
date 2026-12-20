#!/usr/bin/env node
// Upload each package in dist/index.json as the asset of its own release,
// tag <id>-v<version>. A version is published once: if its release already
// has a package, it must be the same bytes (same SHA-256), or this fails and
// the plugin needs a new version number.
//
// A plugin that can't be uploaded never holds the list back: its entry
// goes back to the published one from --previous (or out, if it is new),
// dist/index.json is written again for signing, and the reason is added to
// dist/not-rebuilt.txt, which fails the run once the list is out.
//
//   GH_TOKEN=... node scripts/upload-packages.mjs dist [--previous index.json]
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { arg, latestPublished, readPrevious } from "./lib.mjs";

const argv = process.argv.slice(2);
const dist = path.resolve(argv[0] && !argv[0].startsWith("--") ? argv[0] : "dist");
const previous = readPrevious(arg(argv, "--previous", null));
const index = JSON.parse(fs.readFileSync(path.join(dist, "index.json"), "utf8"));
const notUploaded = [];
/** Put the published entry back in place of `p` (or drop it), with the reason. */
function fallBack(p, why) {
  const before = latestPublished(previous, p.manifest.id);
  const keep = before && before.package?.sha256 !== p.package.sha256 ? before : null;
  const i = index.plugins.indexOf(p);
  if (keep) index.plugins[i] = keep;
  else index.plugins.splice(i, 1);
  notUploaded.push(`${p.manifest.id}: ${why} (${keep ? `kept the published ${keep.manifest.version}` : "left out"})`);
}
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let failed = 0;
for (const p of [...index.plugins]) {
  const { id, version, name } = p.manifest;
  const tag = `${id}-v${version}`;
  const file = path.basename(new URL(p.package.url).pathname);
  const local = path.join(dist, file);
  // A full-access plugin already published is kept in the list without a
  // rebuild, so there is no local file: its release must already have it.
  const built = fs.existsSync(local);
  let exists = true;
  try {
    gh("release", "view", tag);
  } catch {
    exists = false;
  }
  if (!exists && !built) {
    console.error(`FAIL ${tag}: not built and not published`);
    fallBack(p, "not built and not published");
    failed++;
    continue;
  }
  if (!exists) {
    gh("release", "create", tag, local, "--title", `${name} ${version}`, "--notes", `${id} ${version}\nSHA-256 ${p.package.sha256}`, "--latest=false");
    console.log(`new  ${tag}`);
    continue;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mcplugin-"));
  try {
    gh("release", "download", tag, "--pattern", file, "--dir", tmp);
  } catch {
    if (!built) {
      console.error(`FAIL ${tag}: not built and its release has no package`);
      fallBack(p, "not built and its release has no package");
      failed++;
      continue;
    }
    gh("release", "upload", tag, local);
    console.log(`add  ${tag}`);
    continue;
  }
  const sha = crypto.createHash("sha256").update(fs.readFileSync(path.join(tmp, file))).digest("hex");
  if (sha === p.package.sha256) {
    console.log(`same ${tag}`);
  } else {
    console.error(`FAIL ${tag}: this version is already published with other contents. Raise "version" in plugin.toml.`);
    fallBack(p, `${version} is already published with other contents; raise "version"`);
    failed++;
  }
}
if (notUploaded.length) {
  fs.writeFileSync(path.join(dist, "index.json"), JSON.stringify(index, null, 2) + "\n");
  fs.appendFileSync(path.join(dist, "not-rebuilt.txt"), notUploaded.join("\n") + "\n");
}
console.log(failed ? `${failed} package(s) not uploaded; the list keeps their published versions` : "every package is published");
