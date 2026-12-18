// node --test examples/rain-watch
const test = require("node:test");
const assert = require("node:assert");
const rain = require("./rain.js");

const T0 = 1_766_070_000; // a quarter-hour boundary
const steps = (mm) => mm.map((x, i) => ({ t: T0 + i * 900, mm: x }));

test("parses Open-Meteo's 15-minute answer", () => {
  const s = rain.parse({ minutely_15: { time: [T0, T0 + 900], precipitation: [0, 0.4] } });
  assert.deepStrictEqual(s, [
    { t: T0, mm: 0 },
    { t: T0 + 900, mm: 0.4 },
  ]);
  assert.throws(() => rain.parse({ hourly: {} }));
});

test("dry, later, soon and now", () => {
  assert.strictEqual(rain.assess(steps([0, 0, 0, 0]), T0 + 60, 30).state, "dry");
  const soon = rain.assess(steps([0, 0, 0.5, 0]), T0 + 300, 30);
  assert.strictEqual(soon.state, "soon");
  assert.strictEqual(soon.inMin, 25);
  assert.strictEqual(rain.assess(steps([0, 0, 0, 0, 0, 1]), T0, 30).state, "later");
  assert.strictEqual(rain.assess(steps([0.3, 0]), T0 + 100, 30).state, "now");
  // A drizzle under the threshold is dry.
  assert.strictEqual(rain.assess(steps([0.05, 0.05]), T0, 30).state, "dry");
});

test("past steps are ignored", () => {
  assert.strictEqual(rain.assess(steps([2, 0, 0]), T0 + 1000, 30).state, "dry");
});

test("url and distance", () => {
  assert.match(rain.forecastUrl(59.91234, 10.7522), /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=59\.912&longitude=10\.752&minutely_15=precipitation/);
  assert.ok(Math.abs(rain.km({ lat: 59.9, lon: 10.7 }, { lat: 60.9, lon: 10.7 }) - 111.2) < 0.5);
});

test("one warning covers the whole shower", () => {
  // Wet from the third to the fifth step: the warning lasts until the fifth ends.
  const a = rain.assess(steps([0, 0, 0.5, 1, 0.4, 0, 0.6]), T0, 60);
  assert.strictEqual(a.until, T0 + 5 * 900);
  // Still the same shower 20 minutes later, when it counts down.
  assert.strictEqual(rain.assess(steps([0, 0, 0.5, 1, 0.4, 0, 0.6]), T0 + 1200, 60).until, T0 + 5 * 900);
});
