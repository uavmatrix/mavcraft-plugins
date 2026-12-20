// Rain watch: the forecast logic, kept apart from the page so it can be
// tested with `node --test` (see rain.test.js). No MavCraft calls in here.
(function (root) {
  "use strict";

  /** Rain heavier than this (mm in 15 minutes) counts as rain. */
  var WET_MM = 0.1;

  /** Open-Meteo's 15-minute forecast for the next 2 hours and 15 minutes. */
  function forecastUrl(lat, lon) {
    return (
      "https://api.open-meteo.com/v1/forecast?latitude=" +
      lat.toFixed(3) +
      "&longitude=" +
      lon.toFixed(3) +
      "&minutely_15=precipitation&forecast_minutely_15=9&timeformat=unixtime&timezone=GMT"
    );
  }

  /** [{ t: unix seconds of the step's start, mm }] from Open-Meteo's answer. */
  function parse(json) {
    var m = json && json.minutely_15;
    if (!m || !Array.isArray(m.time) || !Array.isArray(m.precipitation)) throw new Error("no 15-minute forecast in the answer");
    var out = [];
    for (var i = 0; i < m.time.length; i++) {
      var mm = m.precipitation[i];
      out.push({ t: Number(m.time[i]), mm: typeof mm === "number" && isFinite(mm) ? mm : 0 });
    }
    return out;
  }

  /**
   * What the next hours hold, from `now` (unix seconds):
   * state "now" (raining in this step), "soon" (rain starts within
   * `leadMin` minutes), "later" (rain later in the forecast) or "dry";
   * `inMin` minutes until it starts, `mm` the wettest step ahead.
   */
  function assess(steps, now, leadMin) {
    var ahead = steps.filter(function (s) {
      return s.t + 900 > now;
    });
    var wettest = ahead.reduce(function (a, s) {
      return Math.max(a, s.mm);
    }, 0);
    if (!ahead.length) return { state: "unknown", inMin: null, mm: 0 };
    // When the wet run that starts at step i ends: one warning covers all of it.
    function until(i) {
      while (i + 1 < ahead.length && ahead[i + 1].mm >= WET_MM) i++;
      return ahead[i].t + 900;
    }
    if (ahead[0].mm >= WET_MM && ahead[0].t <= now) return { state: "now", inMin: 0, mm: ahead[0].mm, wettest: wettest, until: until(0) };
    for (var i = 0; i < ahead.length; i++) {
      if (ahead[i].mm >= WET_MM) {
        var inMin = Math.max(0, Math.round((ahead[i].t - now) / 60));
        return { state: inMin <= leadMin ? "soon" : "later", inMin: inMin, mm: ahead[i].mm, wettest: wettest, until: until(i) };
      }
    }
    return { state: "dry", inMin: null, mm: 0, wettest: 0 };
  }

  /** Kilometres between two points (to fetch again only after a real move). */
  function km(a, b) {
    var r = Math.PI / 180;
    var dLat = (b.lat - a.lat) * r;
    var dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 12742 * Math.asin(Math.sqrt(h));
  }

  /** How long to wait after a failed fetch before trying again. */
  var RETRY_MS = 60 * 1000;
  /** How old a forecast may get before it is fetched again. */
  var REFRESH_MS = 10 * 60 * 1000;

  /**
   * Whether to fetch the forecast now: a position is known, nothing is
   * loading, the last failure was over a minute ago, and there is no
   * forecast yet, it is old, or the drone moved over 3 km since.
   */
  function due(st, nowMs) {
    if (!st.pos || st.loading) return false;
    if (st.retryAt && nowMs < st.retryAt) return false;
    if (!st.steps) return true;
    if (nowMs - st.fetchedAt > REFRESH_MS) return true;
    return !st.fetchedPos || km(st.fetchedPos, st.pos) > 3;
  }

  var api = { WET_MM: WET_MM, RETRY_MS: RETRY_MS, REFRESH_MS: REFRESH_MS, forecastUrl: forecastUrl, parse: parse, assess: assess, km: km, due: due };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.rain = api;
})(this);
