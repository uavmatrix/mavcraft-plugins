// node --test plugins/com.uavmatrix.notams/source
const test = require("node:test");
const assert = require("node:assert");
const N = require("./notam.js");

const BAN = `A1234/26 NOTAMN
Q) ENOR/QRTCA/IV/BO/W/000/004/5955N01045E003
A) ENOR B) 2612201000 C) 2612221800
E) TEMPORARY RESTRICTED AREA ESTABLISHED FOR ROYAL VISIT WI AREA
595400N0104300E - 595400N0104500E - 595500N0104500E - 595500N0104300E.
ALL UAS FLIGHTS PROHIBITED.
F) SFC G) 400FT AGL`;

const CRANE = `A1201/26 NOTAMN
Q) ENOR/QOBCE/IV/M/AE/000/004/5955N01047E001
A) ENGM B) 2612010000 C) 2701312359 EST
E) CRANE ERECTED PSN 595500N0104700E RADIUS 200M. HGT 320FT AMSL. LGT.
F) SFC G) 320FT AMSL`;

const PARA = `A1250/26 NOTAMN
Q) ENOR/QWPLW/IV/M/W/000/055/5956N01042E002
A) ENOR B) 2612201400 C) 2612201600
E) PARACHUTE JUMPING WI 2NM RADIUS OF 595600N0104200E.
F) SFC G) FL055`;

test("reads coordinates in every common form", () => {
  assert.deepStrictEqual(N.coords("5955N01045E"), [[59 + 55 / 60, 10 + 45 / 60]]);
  const [p] = N.coords("595530.5S0104512W");
  assert.ok(Math.abs(p[0] + (59 + 55 / 60 + 30.5 / 3600)) < 1e-9 && p[1] < 0);
  assert.deepStrictEqual(N.coords("FREQ 1234N 9999X"), []);
});

test("reads heights", () => {
  assert.deepStrictEqual(N.height("SFC"), { ft: 0, ref: "agl" });
  assert.deepStrictEqual(N.height("400FT AGL"), { ft: 400, ref: "agl" });
  assert.deepStrictEqual(N.height("1500 FT AMSL"), { ft: 1500, ref: "amsl" });
  assert.deepStrictEqual(N.height("FL095"), { ft: 9500, ref: "fl" });
  assert.deepStrictEqual(N.height("120M AGL"), { ft: 394, ref: "agl" });
  assert.deepStrictEqual(N.height("UNL"), { ft: null, ref: "amsl" });
  assert.strictEqual(N.heightText(N.height("FL055")), "FL055");
});

test("parses a drone ban with a polygon", () => {
  const n = N.parse(BAN);
  assert.strictEqual(n.id, "A1234/26");
  assert.strictEqual(n.fir, "ENOR");
  assert.strictEqual(n.category, "drone");
  assert.strictEqual(n.severity, "block");
  assert.strictEqual(n.shape.kind, "polygon");
  assert.strictEqual(n.shape.ring.length, 5);
  assert.strictEqual(n.from, Date.UTC(2026, 11, 20, 10, 0));
  assert.strictEqual(n.to, Date.UTC(2026, 11, 22, 18, 0));
  assert.deepStrictEqual(n.upper, { ft: 400, ref: "agl" });
  assert.match(n.text, /^TEMPORARY RESTRICTED AREA/);
});

test("parses circles from item E and from the Q-line", () => {
  const crane = N.parse(CRANE);
  assert.strictEqual(crane.category, "obstacle");
  assert.strictEqual(crane.severity, "info");
  assert.strictEqual(crane.shape.kind, "circle");
  assert.strictEqual(crane.shape.radiusM, 200);
  assert.ok(crane.estimated);
  const para = N.parse(PARA);
  assert.strictEqual(para.category, "warning");
  assert.strictEqual(para.severity, "caution");
  assert.ok(Math.abs(para.shape.radiusM - 2 * 1852) < 1);
  // No area in E: the Q-line's circle, unless it is a whole FIR (999 NM).
  const q = N.parse("A0001/26 NOTAMN\nQ) ENOR/QMRLC/IV/NBO/A/000/999/6012N01105E005\nA) ENGM B) 2612200000 C) 2612212359\nE) RWY 01L/19R CLSD.");
  assert.strictEqual(q.category, "aerodrome");
  assert.strictEqual(q.shape.kind, "circle");
  const fir = N.parse("A0002/26 NOTAMN\nQ) ENOR/QXXXX/IV/NBO/E/000/999/6000N01000E999\nA) ENOR B) 2612200000 C) PERM\nE) SOMETHING.");
  assert.strictEqual(fir.shape, null);
  assert.strictEqual(fir.to, null);
});

test("reads the ICAO API's list", () => {
  const list = N.fromIcao([
    { id: "A1234/26", Qcode: "RTCA", all: BAN, location: "ENOR", startdate: "2026-12-20T10:00:00.000Z", enddate: "2026-12-22T18:00:00.000Z" },
    { id: "", all: "" },
  ]);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].source, "ICAO");
  assert.strictEqual(list[0].qcode, "QRTCA");
  assert.throws(() => N.fromIcao({ message: "Invalid API key" }), /Invalid API key/);
});

test("reads the UK bulletin", () => {
  const xml = `<?xml version="1.0"?><Pib><FIRSection><ADSection><NotamList>
    <Notam><Series>H</Series><Number>7668</Number><Year>26</Year><NOF>H7668/26</NOF>
      <ItemE>UNMANNED AIRCRAFT SYSTEM (UAS) OPERATING WI 1NM RADIUS OF 5408N00316W. AVOID.</ItemE>
      <ItemF>SFC</ItemF><ItemG>400FT AGL</ItemG>
      <QLine><Code23>WU</Code23><Code45>LW</Code45></QLine>
      <Coordinates>5408N00316W</Coordinates><Radius>1</Radius>
      <StartValidity>2612200700</StartValidity><EndValidity>2612201800</EndValidity></Notam>
    <Notam><NOF>H7668/26</NOF></Notam>
  </NotamList></ADSection></FIRSection></Pib>`;
  const list = N.fromNats(xml);
  assert.strictEqual(list.length, 1);
  const n = list[0];
  assert.strictEqual(n.source, "NATS");
  assert.strictEqual(n.category, "drone");
  assert.strictEqual(n.severity, "caution");
  assert.strictEqual(n.shape.kind, "circle");
  assert.ok(n.shape.centre[1] < 0);
  assert.throws(() => N.fromNats("<html>down</html>"));
});

const at = (lat, lon, t, amsl, agl) => ({ t, lat, lon, amsl, agl });
const START = Date.UTC(2026, 11, 20, 11, 0);

test("finds what the route crosses, in force and at the right height", () => {
  const list = [N.parse(BAN), N.parse(CRANE), N.parse(PARA)];
  const plan = {
    key: "k",
    start: START,
    duration: 600,
    path: [at(59.89, 10.70, 0, 100, 0), at(59.9083, 10.7333, 120, 160, 60), at(59.9167, 10.7833, 400, 160, 60), at(59.93, 10.80, 600, 100, 0)],
  };
  const f = N.checkRoute(list, plan);
  assert.deepStrictEqual(f.map((x) => [x.id, x.level]), [["A1234/26", "block"]]);
  assert.ok(f[0].at.lat > 59.9);
  // Above the ban's 400 ft: clear of it.
  const high = { ...plan, path: plan.path.map((p) => ({ ...p, agl: 200, amsl: 300 })) };
  assert.deepStrictEqual(N.checkRoute(list, high), []);
  // The parachute area is in force 14:00-16:00 only.
  const later = { ...plan, start: Date.UTC(2026, 11, 20, 14, 30), path: [at(59.9333, 10.70, 0, 100, 60)] };
  assert.deepStrictEqual(N.checkRoute(list, later).map((x) => x.id), ["A1250/26"]);
  assert.deepStrictEqual(N.checkRoute(list, { ...later, start: START }), []);
});

test("draws areas for the map, dashed when not in force now", () => {
  const list = [N.parse(BAN), N.parse(PARA)];
  const g = N.geojson(list, START);
  assert.strictEqual(g.features.length, 2);
  assert.strictEqual(g.features[0].properties.stroke, N.COLORS.restricted, "what blocks a flight is red");
  assert.strictEqual(g.features[0].properties["stroke-dasharray"], undefined);
  assert.strictEqual(g.features[1].properties["stroke-dasharray"], "6 4");
  const ring = g.features[0].geometry.coordinates[0];
  assert.deepStrictEqual(ring[0], ring[ring.length - 1]);
  assert.ok(ring[0][0] > 10 && ring[0][1] > 59, "GeoJSON is [lon, lat]");
  assert.match(g.features[0].properties.description, /SFC – 400 FT AGL/);
  assert.strictEqual(N.geojson(list, START, (c) => c === "warning").features.length, 1);
});

test("keeps the nearby ones, worst first", () => {
  const list = [N.parse(CRANE), N.parse(BAN), N.parse("A0009/26 NOTAMN\nQ) ENOR/QOBCE/IV/M/AE/000/004/6300N01000E001\nA) ENVA B) 2612010000 C) 2701312359\nE) MAST.")];
  const k = N.nearby(list, [59.91, 10.74], 10000, START);
  assert.deepStrictEqual(k.map((n) => n.id), ["A1234/26", "A1201/26"]);
  assert.strictEqual(k[0].distanceM, 0);
  // Ended ones go.
  assert.deepStrictEqual(N.nearby(list, null, 1, Date.UTC(2027, 5, 1)).map((n) => n.id), []);
});

test("settings and sources", () => {
  assert.deepStrictEqual(N.locations("enor, engm;ENZV x KJFK1"), ["ENOR", "ENGM", "ENZV"]);
  assert.match(N.icaoUrl("a b", ["ENOR", "ENGM"]), /api_key=a%20b&format=json.*locations=ENOR%2CENGM$/);
  assert.ok(N.nearUk([51.5, -0.1]) && !N.nearUk([59.9, 10.7]));
});

test("gives short titles", () => {
  assert.strictEqual(N.summary(N.parse(CRANE)), "CRANE ERECTED");
  assert.strictEqual(N.summary(N.parse(PARA)), "PARACHUTE JUMPING");
  assert.ok(N.summary(N.parse(BAN)).length <= 61);
});
