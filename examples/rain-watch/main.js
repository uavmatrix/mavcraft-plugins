// Rain watch: the gadget. Everything MavCraft gives a plugin is on
// window.mavcraft (the SDK, served at _sdk/mavcraft.js), and every call is
// checked against the permissions in plugin.toml:
//
//   telemetry.read  mavcraft.telemetry.subscribe: where the drone is, armed
//   net             mavcraft.net.fetch: Open-Meteo, the only domain listed
//   gadget          mavcraft.gadget.config/setConfig: this gadget's lead time
//   storage         mavcraft.storage: the last forecast, shown at once next time
//   notify          mavcraft.notify: the warning before rain arrives
(function () {
  "use strict";
  var mc = window.mavcraft;
  var rain = window.rain;

  // The plugin's own strings. MavCraft says which language to use.
  var S = {
    en: {
      dry: "Dry for the next 2 hours",
      later: "Rain in {min} min",
      soon: "Rain in {min} min ({mm} mm)",
      now: "Raining: {mm} mm per 15 min",
      unknown: "No forecast",
      waiting: "Waiting for the drone's position",
      loading: "Getting the forecast…",
      failed: "Forecast failed: {error}",
      at: "Open-Meteo · {time}",
      lead: "Warn {min} min ahead",
      warn: "Rain at {name} in about {min} minutes",
      warnNow: "It is raining at {name}",
    },
    nb: {
      dry: "Tørt de neste 2 timene",
      later: "Regn om {min} min",
      soon: "Regn om {min} min ({mm} mm)",
      now: "Regner: {mm} mm per 15 min",
      unknown: "Ingen varsel",
      waiting: "Venter på dronens posisjon",
      loading: "Henter varselet…",
      failed: "Varselet feilet: {error}",
      at: "Open-Meteo · {time}",
      lead: "Varsle {min} min før",
      warn: "Regn ved {name} om omtrent {min} minutter",
      warnNow: "Det regner ved {name}",
    },
    de: {
      dry: "Trocken in den nächsten 2 Stunden",
      later: "Regen in {min} Min.",
      soon: "Regen in {min} Min. ({mm} mm)",
      now: "Es regnet: {mm} mm pro 15 Min.",
      unknown: "Keine Vorhersage",
      waiting: "Warte auf die Position der Drohne",
      loading: "Vorhersage wird geladen…",
      failed: "Vorhersage fehlgeschlagen: {error}",
      at: "Open-Meteo · {time}",
      lead: "{min} Min. vorher warnen",
      warn: "Regen bei {name} in etwa {min} Minuten",
      warnNow: "Bei {name} regnet es",
    },
  };
  var t = function (k, v) {
    return mc.t(S, k, v);
  };

  var LEADS = [15, 30, 45, 60];
  var REFRESH_MS = 10 * 60 * 1000;
  var el = {
    head: document.getElementById("headline"),
    bars: document.getElementById("bars"),
    where: document.getElementById("where"),
    lead: document.getElementById("lead"),
  };
  var st = {
    lead: 30,
    pos: null,
    name: "",
    armed: false,
    steps: null,
    fetchedAt: 0,
    fetchedPos: null,
    error: null,
    loading: false,
    warnedUntil: 0,
  };

  function hhmm(unix) {
    return new Date(unix * 1000).toLocaleTimeString(mc.info ? mc.info.lang : undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function render() {
    el.lead.textContent = t("lead", { min: st.lead });
    var now = Date.now() / 1000;
    el.head.className = "headline";
    if (st.steps) {
      var a = rain.assess(st.steps, now, st.lead);
      el.head.textContent = t(a.state, { min: a.inMin, mm: a.mm.toFixed(1) });
      el.head.classList.add(a.state === "now" ? "now" : a.state === "soon" ? "soon" : a.state === "dry" ? "dry" : "x");
      var ahead = st.steps.filter(function (s) {
        return s.t + 900 > now;
      }).slice(0, 8);
      var max = Math.max(1, ahead.reduce(function (m, s) {
        return Math.max(m, s.mm);
      }, 0));
      el.bars.innerHTML = "";
      ahead.forEach(function (s, i) {
        var b = document.createElement("div");
        b.className = "bar" + (s.mm >= rain.WET_MM ? " wet" : "");
        b.style.height = Math.max(4, (s.mm / max) * 100) + "%";
        b.title = hhmm(s.t) + "  " + s.mm.toFixed(1) + " mm";
        if (i % 2 === 0) {
          var l = document.createElement("span");
          l.textContent = hhmm(s.t);
          b.appendChild(l);
        }
        el.bars.appendChild(b);
      });
      // Open-Meteo's data is CC BY 4.0: the strings name the source.
      el.where.textContent = t("at", { time: hhmm(st.fetchedAt / 1000) });
      el.where.title = el.where.textContent;
      warnIfNeeded(a);
    } else {
      el.head.textContent = st.error ? t("failed", { error: st.error }) : !st.pos ? t("waiting") : st.loading ? t("loading") : t("unknown");
      el.bars.innerHTML = "";
      el.where.textContent = "";
    }
  }

  // One warning per rain shower, only while the drone is armed.
  function warnIfNeeded(a) {
    if (!st.armed) return;
    if (a.state !== "now" && a.state !== "soon") return;
    // Already warned about this shower (also before a reload: it is saved).
    if (Date.now() / 1000 < st.warnedUntil) return;
    st.warnedUntil = a.until;
    save();
    mc.notify(a.state === "now" ? t("warnNow", { name: st.name }) : t("warn", { name: st.name, min: a.inMin }), "warn").catch(function () {});
  }

  // The last forecast and the last warning, kept for next time.
  function save() {
    mc.storage
      .set({ steps: st.steps, fetchedAt: st.fetchedAt, pos: st.fetchedPos, name: st.name, warnedUntil: st.warnedUntil })
      .catch(function () {});
  }

  function due() {
    if (!st.pos || st.loading) return false;
    if (!st.steps) return true;
    if (Date.now() - st.fetchedAt > REFRESH_MS) return true;
    return !st.fetchedPos || rain.km(st.fetchedPos, st.pos) > 3;
  }

  function load() {
    if (!due()) return;
    st.loading = true;
    var at = { lat: st.pos.lat, lon: st.pos.lon };
    render();
    mc.net
      .fetch(rain.forecastUrl(at.lat, at.lon))
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        st.steps = rain.parse(json);
        st.fetchedAt = Date.now();
        st.fetchedPos = at;
        st.error = null;
        // Kept, so the gadget shows the last forecast at once next time.
        save();
      })
      .catch(function (e) {
        st.error = String(e && e.message ? e.message : e);
        st.fetchedAt = Date.now() - REFRESH_MS + 60000; // try again in a minute
      })
      .then(function () {
        st.loading = false;
        render();
      });
  }

  el.lead.addEventListener("click", function () {
    st.lead = LEADS[(LEADS.indexOf(st.lead) + 1) % LEADS.length];
    // Saved with this gadget, so two Rain watch gadgets can differ.
    mc.gadget.setConfig({ lead: st.lead }).catch(function () {});
    render();
  });

  mc.ready.then(function (info) {
    var cfg = (info.gadget && info.gadget.config) || {};
    if (LEADS.indexOf(cfg.lead) >= 0) st.lead = cfg.lead;
    mc.on("config", function (c) {
      if (c && LEADS.indexOf(c.lead) >= 0) st.lead = c.lead;
      render();
    });
    mc.on("lang", render);
    render();
    mc.storage
      .get()
      .then(function (saved) {
        if (saved && Array.isArray(saved.steps) && !st.steps && Date.now() - saved.fetchedAt < 3 * 3600 * 1000) {
          st.steps = saved.steps;
          st.fetchedAt = saved.fetchedAt;
          st.fetchedPos = saved.pos;
          st.name = saved.name || "";
          st.warnedUntil = saved.warnedUntil || 0;
          render();
        }
      })
      .catch(function () {});
    mc.telemetry.subscribe(["lat", "lon", "has_position", "armed"], function (u) {
      var v = u.values;
      var armedNow = !!v.armed;
      // Arming with rain already due warns at once.
      if (armedNow !== st.armed) {
        st.armed = armedNow;
        if (st.armed) render();
      }
      if (u.vehicle) st.name = u.vehicle.name;
      if (v.has_position && typeof v.lat === "number" && (v.lat !== 0 || v.lon !== 0)) st.pos = { lat: v.lat, lon: v.lon };
      if (due()) load();
    });
    // The bars move on as time passes, even without new telemetry.
    setInterval(function () {
      render();
      load();
    }, 60000);
  });
})();
