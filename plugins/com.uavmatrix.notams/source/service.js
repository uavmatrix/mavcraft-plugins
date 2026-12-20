// NOTAMs: the service page. No window; it runs in MavCraft's main window
// while the plugin is on. It fetches NOTAMs around the drone or the plan,
// draws them on every map, checks the plan, sets the Preflight row and keeps
// everything in storage for the gadget (and for next start, offline).
//
//   net             ICAO API (the pilot's own key) and the UK bulletin (NATS)
//   telemetry.read  where the drone is
//   map.layer       the "notams" live layer on the 2D, 3D and pop-out maps
//   plan.check      the plan in Plan, and findings for its airspace check
//   preflight.item  the NOTAMs row in Preflight
//   storage         the NOTAMs, read by the gadget
(function () {
  "use strict";
  var mc = window.mavcraft;
  var N = window.notam;
  var t = function (k, v) {
    return mc.t(window.NOTAM_STRINGS, k, v);
  };

  /** storage holds at most 256 KB; leave room. */
  var STORAGE_MAX = 230 * 1024;
  var RETRY_MS = 2 * 60 * 1000;
  /** Older than this, the Preflight row says the data is out of date. */
  var STALE_MS = 3 * 3600 * 1000;

  var st = {
    settings: {},
    pos: null,
    plan: null,
    list: [],
    fetchedAt: 0,
    fetchedAt0: null,
    centre: null,
    errors: {},
    sources: [],
    loading: false,
    retryAt: 0,
    sig: "",
  };

  function radiusM() {
    var km = Number(st.settings.radius) || 30;
    return km * 1000;
  }

  /** Where to look: the plan's start when there is a plan, else the drone. */
  function centre() {
    var p = st.plan && st.plan.path && st.plan.path[0];
    if (p) return [p.lat, p.lon];
    return st.pos;
  }

  function sources(c) {
    var out = [];
    var key = String(st.settings["icao-key"] || "").trim();
    var locs = N.locations(st.settings.locations);
    if (key && locs.length) out.push({ id: "ICAO", url: N.icaoUrl(key, locs), read: function (r) { return r.json().then(N.fromIcao); } });
    if (st.settings.uk !== false && N.nearUk(c)) out.push({ id: "NATS", url: N.NATS_URL, read: function (r) { return r.text().then(N.fromNats); } });
    return out;
  }

  /** The settings that change what is fetched, so a change fetches again. */
  function settingsSig() {
    return [st.settings["icao-key"] ? "k" : "", N.locations(st.settings.locations).join(","), st.settings.uk !== false, st.settings.radius].join("|");
  }

  function due(force) {
    var c = centre();
    if (!c || st.loading) return false;
    if (force) return true;
    if (st.retryAt && Date.now() < st.retryAt) return false;
    if (settingsSig() !== st.sig) return true;
    var every = Math.max(10, Number(st.settings.refresh) || 30) * 60 * 1000;
    if (Date.now() - st.fetchedAt > every) return true;
    // Moved far from where they were fetched.
    return !st.centre || N.distanceTo({ centre: st.centre, radiusNm: 0 }, c) > radiusM() / 2;
  }

  function refresh(force) {
    if (!due(force)) return;
    var c = centre();
    var list = sources(c);
    st.sig = settingsSig();
    if (!list.length) {
      st.sources = [];
      st.errors = {};
      publish();
      return;
    }
    st.loading = true;
    save();
    var got = [];
    var errors = {};
    var chain = Promise.resolve();
    list.forEach(function (s) {
      chain = chain.then(function () {
        return mc.net
          .fetch(s.url)
          .then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return s.read(r);
          })
          .then(function (ns) {
            got = got.concat(ns);
          })
          .catch(function (e) {
            errors[s.id] = String(e && e.message ? e.message : e).slice(0, 120);
          });
      });
    });
    chain.then(function () {
      st.loading = false;
      st.errors = errors;
      st.sources = list.map(function (s) {
        return s.id;
      });
      var ok = list.length > Object.keys(errors).length;
      if (ok) {
        st.list = keep(got, c);
        st.fetchedAt = Date.now();
        st.centre = c;
        st.retryAt = 0;
      } else {
        st.retryAt = Date.now() + RETRY_MS;
      }
      publish();
    });
  }

  /** One of each id (the first source wins), near the drone or along the plan. */
  function keep(list, c) {
    var seen = {};
    var uniq = list.filter(function (n) {
      if (seen[n.id]) return false;
      seen[n.id] = true;
      return true;
    });
    var r = radiusM();
    var now = Date.now();
    if (st.plan && st.plan.path && st.plan.path.length) {
      // Near any point of the route.
      var near = {};
      st.plan.path.forEach(function (p, i) {
        if (i % 5 !== 0 && i !== st.plan.path.length - 1) return;
        N.nearby(uniq, [p.lat, p.lon], r, now, 400).forEach(function (n) {
          near[n.id] = n;
        });
      });
      // Distances from the drone or the plan's start, for the list.
      return N.nearby(
        uniq.filter(function (n) {
          return near[n.id];
        }),
        c,
        Infinity,
        now,
        400,
      );
    }
    return N.nearby(uniq, c, r, now, 400);
  }

  // ------------------------------------------------------------ out to MavCraft

  function publish() {
    draw();
    check();
    preflight();
    save();
  }

  function draw() {
    mc.map.set("notams", N.geojson(st.list, Date.now())).catch(function (e) {
      console.warn("NOTAMs: map", e);
    });
  }

  function check() {
    if (!st.plan) return;
    mc.plan.report(st.plan.key, N.checkRoute(st.list, st.plan)).catch(function () {});
  }

  function preflight() {
    var item;
    var c = centre();
    var age = st.fetchedAt ? Date.now() - st.fetchedAt : null;
    var src = sourcesNow();
    var detail = src.length ? t("updated", { sources: src.join(", "), age: ago(age) }) : t("pfNoSourceHelp");
    if (!sources(c || [0, 0]).length && !st.list.length) item = { level: "unknown", value: t("pfNoSource"), detail: detail };
    else if (age === null) item = { level: "unknown", value: st.loading ? t("loading") : t("pfNoData"), detail: detail };
    else if (st.plan) {
      var f = N.checkRoute(st.list, st.plan);
      var blocks = f.filter(function (x) {
        return x.level === "block";
      });
      if (blocks.length) item = { level: "bad", value: t("pfBlocks", { count: blocks.length }), detail: blocks[0].text };
      else if (f.length) item = { level: "unknown", value: t("pfRoute", { count: f.length }), detail: f[0].text };
      else item = { level: "ok", value: t("pfClear"), detail: detail };
    } else {
      var here = c
        ? st.list.filter(function (n) {
            return n.shape && N.activeAt(n, Date.now()) && N.inside(n.shape, c) && n.severity !== "info";
          })
        : [];
      if (here.length) item = { level: here[0].severity === "block" ? "bad" : "unknown", value: t("pfHere", { count: here.length }), detail: here[0].id + " · " + N.summary(here[0]) };
      else item = { level: "ok", value: t("pfNone"), detail: detail };
    }
    if (age !== null && age > STALE_MS && item.level === "ok") item = { level: "unknown", value: t("pfOld", { age: ago(age) }), detail: detail };
    mc.preflight.set(item).catch(function () {});
  }

  function sourcesNow() {
    return st.sources.filter(function (s) {
      return !st.errors[s];
    });
  }

  function ago(ms) {
    if (ms === null) return "";
    var min = Math.round(ms / 60000);
    return min < 1 ? t("justNow") : min < 120 ? t("minAgo", { min: min }) : t("hAgo", { h: Math.round(min / 60) });
  }

  // ------------------------------------------------------------ storage

  /** A NOTAM as kept: circles by centre and radius (the ring is rebuilt). */
  function slim(n) {
    var s = {};
    for (var k in n) if (k !== "shape") s[k] = n[k];
    s.text = String(n.text).slice(0, 600);
    if (n.shape)
      s.shape =
        n.shape.kind === "circle"
          ? { kind: "circle", centre: n.shape.centre, radiusM: n.shape.radiusM }
          : {
              kind: "polygon",
              ring: n.shape.ring.map(function (p) {
                return [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
              }),
            };
    return s;
  }

  function unslim(s) {
    if (s.shape && s.shape.kind === "circle") s.shape.ring = N.circle(s.shape.centre, s.shape.radiusM);
    return s;
  }

  function save() {
    var list = st.list.map(slim);
    var out = { v: 1, list: list, fetchedAt: st.fetchedAt, centre: st.centre, errors: st.errors, sources: st.sources, loading: st.loading, sig: st.sig };
    // The furthest go first when it doesn't fit.
    while (JSON.stringify(out).length > STORAGE_MAX && out.list.length) out.list = out.list.slice(0, Math.floor(out.list.length * 0.8));
    mc.storage.set(out).catch(function (e) {
      console.warn("NOTAMs: storage", e);
    });
  }

  // ------------------------------------------------------------ start

  mc.ready.then(function () {
    Promise.all([mc.settings.get(), mc.storage.get().catch(function () { return {}; })]).then(function (r) {
      st.settings = r[0] || {};
      var saved = r[1] || {};
      if (saved.v === 1 && Array.isArray(saved.list)) {
        st.list = saved.list.map(unslim);
        st.fetchedAt = saved.fetchedAt || 0;
        st.centre = saved.centre || null;
        st.sources = saved.sources || [];
        st.sig = saved.sig || "";
      }
      // What was kept shows at once, also offline.
      publish();

      mc.on("settings", function (s) {
        st.settings = s || {};
        refresh(false);
        preflight();
      });
      mc.on("plan", function (p) {
        st.plan = p;
        if (!p) {
          preflight();
          return;
        }
        check();
        preflight();
        refresh(false);
      });
      mc.on("command", function (c) {
        if (c.id === "refresh") refresh(true);
      });
      mc.telemetry.subscribe(["lat", "lon", "has_position"], function (u) {
        var v = u.values || {};
        st.pos = u.vehicle && v.has_position ? [v.lat, v.lon] : st.pos;
      });
      mc.plan.watch().catch(function () {});
      // Due checks every 30 s; the map's dashed/solid look follows the clock each minute.
      setInterval(function () {
        refresh(false);
      }, 30000);
      setInterval(function () {
        draw();
        preflight();
      }, 60000);
      setTimeout(function () {
        refresh(false);
      }, 1500);
    });
  });
})();
