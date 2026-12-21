import test from "node:test";
import assert from "node:assert";
import { newerThanLegacy } from "./legacy-index.mjs";

test("leaves out entries older MavCraft can't read", () => {
  const e = (m) => ({ manifest: { id: "a.b.c", version: "1.0.0", permissions: [], ...m } });
  assert.strictEqual(newerThanLegacy(e({ permissions: ["gadget", "net"] })), null);
  assert.match(newerThanLegacy(e({ permissions: ["map.layer"] })), /map\.layer/);
  assert.match(newerThanLegacy(e({ map_layers: [{ id: "x", live: true }] })), /live/);
  assert.strictEqual(newerThanLegacy(e({ map_layers: [{ id: "x", file: "x.geojson" }] })), null);
  assert.match(newerThanLegacy(e({ settings: [{ id: "k", kind: "secret" }] })), /secret/);
  assert.match(newerThanLegacy(e({ voices: [{ id: "ava", lang: "de" }] })), /voice/);
});
