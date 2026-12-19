// Shared by the registry scripts: listings, fetching a plugin's source at
// its pinned commit, and the full-access program targets.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ID = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
export const SHA = /^[0-9a-f]{40}$/;
export const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const cli = process.env.MAVCRAFT_PLUGIN || "mavcraft-plugin";

/** Largest package per kind, as MavCraft takes them (package.rs). */
export const MAX_PACKAGE = { native: 160 << 20, other: 25 << 20 };

/**
 * Which computers build which full-access program targets. Each runner
 * builds the targets it hosts (Windows and macOS build both of theirs).
 */
export const RUNNERS = {
  "ubuntu-latest": ["x86_64-unknown-linux-gnu"],
  "ubuntu-24.04-arm": ["aarch64-unknown-linux-gnu"],
  "windows-latest": ["x86_64-pc-windows-msvc", "aarch64-pc-windows-msvc"],
  "macos-latest": ["aarch64-apple-darwin", "x86_64-apple-darwin"],
};
export const TARGETS = Object.values(RUNNERS).flat();

/** Licences a full-access plugin may not use: its code must be open. */
export const CLOSED_LICENCES = /^(LicenseRef-.*|UNLICENSED|NONE|NOASSERTION|proprietary|commercial)$/i;

export function run(cmd, argv, cwd, opts = {}) {
  const out = execFileSync(cmd, argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...opts });
  return typeof out === "string" ? out.trim() : "";
}

export function arg(args, name, dflt) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
}

export function args_all(args, name) {
  return args.flatMap((a, i) => (args[i - 1] === name ? [a] : []));
}

/** The ids with a plugins/<id>/listing.json, sorted. */
export function listingIds() {
  return fs
    .readdirSync(path.join(root, "plugins"))
    .filter((d) => fs.existsSync(path.join(root, "plugins", d, "listing.json")))
    .sort();
}

export function readListing(id) {
  return JSON.parse(fs.readFileSync(path.join(root, "plugins", id, "listing.json"), "utf8"));
}

/**
 * The folder holding the plugin's plugin.toml: this repository's checkout
 * for "repo": "self", otherwise a fresh shallow clone at the pinned commit.
 */
export function sourceDir(id, src) {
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

/**
 * A full-access plugin's program paths by target, read from plugin.toml
 * before the programs exist (`mavcraft-plugin manifest` needs them built).
 * Null when the plugin is not a full-access one. The CLI checks the real
 * manifest after the build, so a path read wrongly here fails there.
 */
export function nativePrograms(dir) {
  const text = fs.readFileSync(path.join(dir, "plugin.toml"), "utf8");
  if (!/^\s*kind\s*=\s*"native"/m.test(text) || !/^\s*\[native\]/m.test(text)) return null;
  const out = {};
  for (const t of TARGETS) {
    const m = text.match(new RegExp(`(?:^|[\\s{,])"?${t}"?\\s*=\\s*"([^"]+)"`, "m"));
    if (m) out[t] = m[1];
  }
  return out;
}

/** A published index's entries by `<id>@<version>` (empty if there is none). */
export function readPrevious(file) {
  const list = file && fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")).plugins ?? []) : [];
  return new Map(list.map((p) => [`${p.manifest?.id}@${p.manifest?.version}`, p]));
}

/** The newest published entry of a plugin, by semver. */
export function latestPublished(previous, id) {
  const key = (v) => v.split(/[.+-]/).slice(0, 3).map(Number);
  let best = null;
  for (const p of previous.values()) {
    if (p.manifest?.id !== id) continue;
    if (!best) best = p;
    else {
      const a = key(p.manifest.version);
      const b = key(best.manifest.version);
      if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) best = p;
    }
  }
  return best;
}
