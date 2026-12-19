#!/usr/bin/env node
// Upload each package in dist/index.json as the asset of its own release,
// tag <id>-v<version>. A version is published once: if its release already
// has a package, it must be the same bytes (same SHA-256), or this fails and
// the plugin needs a new version number.
//
//   GH_TOKEN=... node scripts/upload-packages.mjs dist
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dist = path.resolve(process.argv[2] || "dist");
const index = JSON.parse(fs.readFileSync(path.join(dist, "index.json"), "utf8"));
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let failed = 0;
for (const p of index.plugins) {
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
    failed++;
  }
}
process.exit(failed ? 1 : 0);
