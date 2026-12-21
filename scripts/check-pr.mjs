#!/usr/bin/env node
// Rules for a pull request, on top of building every listing:
//
// - every plugins/<id>/listing.json is well formed;
// - a pull request from outside the maintainers may only add or change
//   community listings with "reviewed": false, and may not touch
//   blocked.json, scripts, workflows, "official" listings, or the code of a
//   plugin listed from this repository ("repo": "self", like the examples
//   the official Rain watch is built from);
// - a Dependabot pull request (DEPENDABOT=true) may change workflows, but
//   only the version of an action on a `uses:` line, and nothing else.
//
// With BASE set it also writes the listings the pull request changes to
// $GITHUB_OUTPUT (`changed` and `deleted`, space separated, and `only_listings`
// = true when it changes nothing else), for scripts/review.mjs.
//
//   BASE=<base sha> MAINTAINER=true|false [DEPENDABOT=true] node scripts/check-pr.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ID = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const problems = [];

function listing(id, text) {
  let l;
  try {
    l = JSON.parse(text);
  } catch (e) {
    return problems.push(`${id}: listing.json is not JSON (${e.message})`);
  }
  const keys = Object.keys(l).filter((k) => !["section", "reviewed", "source"].includes(k));
  if (keys.length) problems.push(`${id}: unknown keys ${keys.join(", ")}`);
  if (!["official", "community"].includes(l.section)) problems.push(`${id}: section must be "official" or "community"`);
  if (typeof l.reviewed !== "boolean") problems.push(`${id}: reviewed must be true or false`);
  const s = l.source ?? {};
  if (s.repo === "self") {
    if (s.commit !== "self") problems.push(`${id}: a plugin in this repository uses "commit": "self"`);
  } else {
    if (!REPO.test(s.repo ?? "")) problems.push(`${id}: source.repo must be owner/name on GitHub`);
    if (!SHA.test(s.commit ?? "")) problems.push(`${id}: source.commit must be a full 40-character commit SHA`);
  }
  if (typeof s.path !== "string" || s.path.split("/").some((p) => p === "..")) problems.push(`${id}: source.path must be a folder in the repository`);
  return l;
}

const ids = fs.readdirSync(path.join(root, "plugins")).filter((d) => fs.statSync(path.join(root, "plugins", d)).isDirectory());
const now = {};
for (const id of ids) {
  if (!ID.test(id)) problems.push(`plugins/${id}: the folder name must be the plugin id (like com.example.my-plugin)`);
  const f = path.join(root, "plugins", id, "listing.json");
  if (!fs.existsSync(f)) problems.push(`plugins/${id}: needs a listing.json`);
  else now[id] = listing(id, fs.readFileSync(f, "utf8"));
}

const base = process.env.BASE;
const maintainer = process.env.MAINTAINER === "true";
const dependabot = process.env.DEPENDABOT === "true";
// A changed line that only names an action at a new version, as Dependabot
// writes it: `uses: owner/repo[/path]@ref`, maybe with a `# vX.Y.Z` comment.
const USES = /^[+-]\s*(-\s+)?uses:\s*[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[A-Za-z0-9_.-]+(\s+#\s*[A-Za-z0-9_. -]*)?\s*$/;
function onlyActionVersions(f) {
  const diff = execFileSync("git", ["diff", "--unified=0", `${base}...HEAD`, "--", f], { cwd: root, encoding: "utf8" });
  const lines = diff.split("\n").filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
  return lines.length > 0 && lines.every((l) => USES.test(l));
}
if (base) {
  const files = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const listed = files.map((f) => f.match(/^plugins\/([^/]+)\/listing\.json$/)?.[1]).filter(Boolean);
  const changedIds = listed.filter((id) => now[id]);
  const deletedIds = listed.filter((id) => !now[id]);
  const onlyListings = files.length > 0 && files.length === listed.length;
  console.log(`listings changed: ${changedIds.join(" ") || "none"}; removed: ${deletedIds.join(" ") || "none"}`);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changedIds.join(" ")}\ndeleted=${deletedIds.join(" ")}\nonly_listings=${onlyListings}\n`);
}
if (base && !maintainer) {
  const changed = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  // Folders listed plugins are built from in this repository, as main has
  // them and as the pull request has them: changing one changes what the
  // registry publishes for that listing, whatever its listing.json says.
  const selfDirs = new Set();
  const addSelf = (l) => {
    if (l?.source?.repo === "self" && typeof l.source.path === "string") selfDirs.add(l.source.path.replace(/^\/+|\/+$/g, ""));
  };
  for (const l of Object.values(now)) addSelf(l);
  const baseIds = execFileSync("git", ["ls-tree", "-d", "--name-only", `${base}:plugins`], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  for (const id of baseIds) {
    try {
      addSelf(JSON.parse(execFileSync("git", ["show", `${base}:plugins/${id}/listing.json`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })));
    } catch {
      /* no listing there */
    }
  }
  for (const f of changed) {
    const inSelf = [...selfDirs].find((d) => d && (f === d || f.startsWith(`${d}/`)));
    if (inSelf) problems.push(`${f}: ${inSelf} is the source of a listed plugin; only maintainers change it`);
    const m = f.match(/^plugins\/([^/]+)\/listing\.json$/);
    if (!m) {
      if (dependabot && /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) && onlyActionVersions(f)) continue;
      if (f.startsWith("plugins/") || f === "blocked.json" || f.startsWith("scripts/") || f.startsWith(".github/"))
        problems.push(`${f}: only maintainers change this; open an issue if it needs changing`);
      continue;
    }
    const id = m[1];
    let before = null;
    try {
      before = JSON.parse(execFileSync("git", ["show", `${base}:${f}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    } catch {
      /* a new listing */
    }
    const after = now[id];
    if (before?.section === "official" || after?.section === "official") problems.push(`${id}: only UAVmatrix's own plugins are "official"`);
    if (after?.reviewed && !before?.reviewed) problems.push(`${id}: "reviewed" is set by a maintainer after review; leave it false`);
    if (before && after && after.reviewed && before.source?.commit !== after.source?.commit)
      problems.push(`${id}: a new commit needs a new review; set "reviewed": false`);
  }
  const touched = new Set(changed.map((f) => f.match(/^plugins\/([^/]+)\//)?.[1]).filter(Boolean));
  if (touched.size > 1) problems.push(`one plugin per pull request, please (this one changes ${[...touched].join(", ")})`);
}

if (problems.length) {
  for (const p of problems) console.error(`FAIL ${p}`);
  process.exit(1);
}
console.log(`ok: ${ids.length} listing(s)${base && !maintainer ? ", pull request rules" : ""}`);
