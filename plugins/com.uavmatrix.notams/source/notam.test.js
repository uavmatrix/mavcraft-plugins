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

test("reads the FAA NOTAM Search (worldwide)", () => {
  // As the FAA answers (trimmed): an ICAO-format NOTAM, a US domestic one
  // without ICAO text, a cancelled one and an empty row.
  const page = {
    totalNotamCount: 61,
    error: "",
    notamList: [
      {
        facilityDesignator: "ENOR", icaoId: "ENOR", notamNumber: "B0701/26", cancelledOrExpired: false,
        startDate: "10/26/2026 0600", endDate: "01/23/2027 1900",
        icaoMessage: "B0701/26 NOTAMN\r\nQ) ENOR/QWULW/IV/BO /W /000/006/6339N01105E001\r\nA) ENOR B) 2610260600 C) 2701231900\r\nD) DAILY 0600-1900\r\nE) UNMANNED ACFT (BLOS) WILL TAKE PLACE IN NESVATNET AREA PSN \r\n633931N 0110517E - 633903N 0110423E - 633849N 0110452E - 633919N \r\n0110609E - (633931N 0110517E). MAX HGT 400FT AGL.\r\nF) GND G) 600FT AMSL",
      },
      {
        facilityDesignator: "JFK", icaoId: "KJFK", notamNumber: "LTA-N90-129", cancelledOrExpired: false,
        startDate: "01/13/2026 1700", endDate: "PERM", icaoMessage: " ", traditionalMessageFrom4thWord: "Availability of RNAV Approaches at John F. Kennedy",
      },
      { facilityDesignator: "ENGM", icaoId: "ENGM", notamNumber: "A0001/26", cancelledOrExpired: true, icaoMessage: "A0001/26 NOTAMC" },
      { facilityDesignator: "ENGM", icaoId: "ENGM", notamNumber: "SWEN2154", snowtam: true, icaoMessage: "SWEN2154 ENGM 12210450\r\n(SNOWTAM 2154" },
      { facilityDesignator: "ENOR", icaoId: "ENOR", notamNumber: "B0002/26", icaoMessage: "B0002/26 NOTAMN\r\nQ) ENOR/QKKKK/K/K/K/000/999/6000N01000E999\r\nA) ENOR B) 2612010000 C) 2701010000\r\nE) CHECKLIST YEAR=2026 0008" },
      { facilityDesignator: "ENGM", icaoId: "ENGM", notamNumber: "A0003/26", startDate: "12/01/2026 0000", endDate: "01/01/2027 0000", icaoMessage: "A0003/26 NOTAMN\r\nQ) ENOR/QRDCA/IV/BO/W/000/030/5957N01055E005\r\nA) ENGM B) 2612010000 C) 2701010000\r\nE) TEMPO DANGER AREA &apos;AREA SKI&apos; ESTABLISHED" },
      {},
    ],
  };
  const { list, total } = N.fromFaa(page);
  assert.strictEqual(total, 61);
  assert.strictEqual(list.length, 3);
  const [uas, lta, ski] = list;
  assert.match(ski.text, /'AREA SKI'/);
  assert.strictEqual(uas.id, "B0701/26");
  assert.strictEqual(uas.source, "FAA");
  assert.strictEqual(uas.fir, "ENOR");
  assert.strictEqual(uas.category, "drone");
  assert.strictEqual(uas.shape.kind, "polygon");
  assert.strictEqual(uas.from, Date.UTC(2026, 9, 26, 6, 0));
  assert.strictEqual(uas.to, Date.UTC(2027, 0, 23, 19, 0));
  assert.strictEqual(lta.id, "KJFK LTA-N90-129");
  assert.strictEqual(lta.to, null);
  assert.match(lta.text, /RNAV/);
  assert.throws(() => N.fromFaa({ error: "Invalid search" }), /Invalid search/);
  assert.strictEqual(N.faaBody(["ENGM", "ENOR"], 30), "searchType=0&designatorsForLocation=ENGM%2CENOR&offset=30&notamsOnly=false");
  assert.strictEqual(N.faaTime("10/26/2026 0600EST"), Date.UTC(2026, 9, 26, 6, 0));
  assert.strictEqual(N.faaTime("PERM"), null);
  // The FIR named in a nearby aerodrome's Q-line.
  assert.deepStrictEqual(N.firsOf(list, ["ENOR", "ENGM"]), { ENOR: "ENOR", ENGM: "ENOR" });
});

test("finds aerodromes near a place and by name", () => {
  const A = N.aerodromes("ENGM|Oslo Airport|60.1939|11.1004|L\nENKJ|Kjeller|59.9693|11.0361|S\nENRY|Moss Airport, Rygge|59.3789|10.7856|M\nENZV|Stavanger Airport, Sola|58.8767|5.6378|L");
  const oslo = [59.91, 10.75];
  // Within the distance: the bigger ones first.
  assert.deepStrictEqual(N.nearestAerodromes(A, oslo, 40000).map((a) => a.code), ["ENGM", "ENKJ"]);
  // None within: still the nearest one, so its FIR can be learned.
  assert.deepStrictEqual(N.nearestAerodromes(A, [59.5, 9.5], 10000).map((a) => a.code), ["ENRY"]);
  assert.deepStrictEqual(N.nearestAerodromes(A, null, 10000), []);
  assert.deepStrictEqual(N.searchAerodromes(A, "stavanger").map((a) => a.code), ["ENZV"]);
  assert.deepStrictEqual(N.searchAerodromes(A, "engm").map((a) => a.code), ["ENGM"]);
  assert.deepStrictEqual(N.searchAerodromes(A, "air").map((a) => a.code), ["ENGM", "ENZV", "ENRY"]);
  // The real list loads and holds the big Norwegian airports.
  const all = N.aerodromes(require("./aerodromes.js"));
  assert.ok(all.length > 5000);
  assert.deepStrictEqual(N.searchAerodromes(all, "gardermoen").map((a) => a.code), ["ENGM"]);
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
  assert.deepStrictEqual(N.badLocations("ENOR,FIR engm"), ["FIR"]);
  assert.ok(N.nearUk([51.5, -0.1]) && !N.nearUk([59.9, 10.7]));
});

test("gives short titles", () => {
  assert.strictEqual(N.summary(N.parse(CRANE)), "CRANE ERECTED");
  assert.strictEqual(N.summary(N.parse(PARA)), "PARACHUTE JUMPING");
  assert.ok(N.summary(N.parse(BAN)).length <= 61);
});
