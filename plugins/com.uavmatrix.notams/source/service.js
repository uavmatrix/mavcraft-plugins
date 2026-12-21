// NOTAMs: the service page. No window; it runs in MavCraft's main window
// while the plugin is on. It fetches NOTAMs around the plan, the drone or
// the map, draws them on every map, checks the plan, sets the Preflight row
// and keeps everything in storage for the gadget (and for next start,
// offline).
//
//   net             the FAA NOTAM Search (worldwide) and the UK bulletin (NATS)
//   telemetry.read  where the drone is
//   map.layer       the "notams" live layer, and where the map looks
//   plan.check      the plan in Plan, and findings for its airspace check
//   preflight.item  the NOTAMs row in Preflight
//   storage         the NOTAMs, read by the gadget; the gadget's location picks
(function () {
  "use strict";
  var mc = window.mavcraft;
  var N = window.notam;
  var AERO = N.aerodromes(window.NOTAM_AERODROMES);
  var t = function (k, v) {
    return mc.t(window.NOTAM_STRINGS, k, v);
  };

  /** storage holds at most 256 KB; leave room. */
  var STORAGE_MAX = 230 * 1024;
  var RETRY_MS = 2 * 60 * 1000;
  /** Moving the map or the drone fetches again at most this often. */
  var MIN_GAP_MS = 5 * 60 * 1000;
  /** Older than this, the Preflight row says the data is out of date. */
  var STALE_MS = 3 * 3600 * 1000;
  /** The FAA answers 30 a page; this many pages at most per fetch. */
  var MAX_PAGES = 20;
  /** Aerodromes asked about around a place, and locations in all. */
  var MAX_AUTO = 6;
  var MAX_LOCS = 20;
  /** Needs POST in net.fetch and map.view (MavCraft with plugin host revision 2). */
  var HOST_OK = !!(mc.map && typeof mc.map.view === "function");

  var st = {
    settings: {},
    pos: null,
    mapPos: null,
    plan: null,
    list: [],
    fetchedAt: 0,
    triedAt: 0,
    centre: null,
    where: "",
    locs: [],
    firs: {},
    picks: { auto: true, codes: [], rev: 0 },
    refreshReq: 0,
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

  /** Where to look and why: the plan's start, else the drone, else the map's middle. */
  function place() {
    var p = st.plan && st.plan.path && st.plan.path[0];
    if (p) return { at: [p.lat, p.lon], where: "plan" };
    if (st.pos) return { at: st.pos, where: "drone" };
    if (st.mapPos) return { at: st.mapPos, where: "map" };
    return { at: null, where: "" };
  }

  /** The codes the pilot picked in the gadget and typed on the plugin's page. */
  function manualCodes() {
    var out = [];
    (st.picks.codes || []).concat(N.locations(st.settings.locations)).forEach(function (c) {
      if (/^[A-Z]{4}$/.test(c) && out.indexOf(c) < 0) out.push(c);
    });
    return out;
  }

  /** Aerodromes near the place (when automatic is on) and the FIRs learned for them. */
  var AERO_CODES = {};
  AERO.forEach(function (a) {
    AERO_CODES[a.code] = true;
  });
  function isAerodrome(c) {
    return !!AERO_CODES[c];
  }

  function autoCodes(at) {
    if (st.picks.auto === false) return { aero: [], firs: [] };
    var aero = at
      ? N.nearestAerodromes(AERO, at, radiusM(), MAX_AUTO).map(function (a) {
          return a.code;
        })
      : [];
    var firs = [];
    aero.concat(manualCodes()).forEach(function (c) {
      var f = st.firs[c];
      if (f && firs.indexOf(f) < 0) firs.push(f);
    });
    return { aero: aero, firs: firs };
  }

  function locationsFor(at) {
    var a = autoCodes(at);
    var out = [];
    a.firs.concat(manualCodes(), a.aero).forEach(function (c) {
      if (out.indexOf(c) < 0) out.push(c);
    });
    return { all: out.slice(0, MAX_LOCS), aero: a.aero };
  }

  /** Why nothing can be fetched, or "" when something can. */
  function waiting(pl) {
    if (!HOST_OK) return "update";
    var faa = st.settings.faa !== false;
    var uk = st.settings.uk !== false && pl.at && N.nearUk(pl.at);
    if (!faa && !uk) return st.settings.uk !== false && !pl.at ? "noPlace" : "noSource";
    if (faa && !uk && !locationsFor(pl.at).all.length) return pl.at ? "noAerodrome" : "noPlace";
    return "";
  }

  function sources(pl) {
    var out = [];
    if (st.settings.faa !== false) {
      var locs = locationsFor(pl.at).all;
      if (locs.length) out.push({ id: "FAA", locs: locs, run: fetchFaa });
    }
    if (st.settings.uk !== false && pl.at && N.nearUk(pl.at))
      out.push({
        id: "NATS",
        locs: [],
        run: function () {
          return mc.net.fetch(N.NATS_URL).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.text().then(N.fromNats);
          });
        },
      });
    return out;
  }

  /** Every page of the FAA search for some locations. */
  function fetchFaa(locs) {
    var got = [];
    function page(offset, n) {
      return mc.net
        .fetch(N.FAA_URL, { method: "POST", body: N.faaBody(locs, offset), contentType: "application/x-www-form-urlencoded" })
        .then(function (r) {
          if (r.status === 403 || r.status === 429) throw new Error(t("errBusy", { status: r.status }));
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json().catch(function () {
            throw new Error(t("errAnswer"));
          });
        })
        .then(function (json) {
          var res = N.fromFaa(json);
          got = got.concat(res.list);
          var count = (json.notamList || []).length;
          if (count && offset + count < res.total && n + 1 < MAX_PAGES) return page(offset + count, n + 1);
          return got;
        });
    }
    return page(0, 0);
  }

  /** The settings and picks that change what is fetched, so a change fetches again. */
  function settingsSig() {
    return [st.settings.faa !== false, st.settings.uk !== false, st.settings.radius, manualCodes().join(","), st.picks.auto !== false].join("|");
  }

  function due(force) {
    if (st.loading || !HOST_OK) return false;
    var pl = place();
    if (!sources(pl).length) return false;
    if (force) return true;
    if (st.retryAt && Date.now() < st.retryAt) return false;
    if (settingsSig() !== st.sig) return true;
    var every = Math.max(10, Number(st.settings.refresh) || 60) * 60 * 1000;
    if (Date.now() - st.fetchedAt > every) return true;
    if (Date.now() - st.triedAt < MIN_GAP_MS) return false;
    // Moved far from where they were fetched.
    if (!pl.at) return false;
    return !st.centre || N.distanceTo({ centre: st.centre, radiusNm: 0 }, pl.at) > radiusM() / 2;
  }

  function refresh(force) {
    if (!due(force)) {
      publishState();
      return;
    }
    var pl = place();
    var list = sources(pl);
    st.sig = settingsSig();
    st.loading = true;
    st.triedAt = Date.now();
    st.errors = {};
    st.locs = list.length && list[0].id === "FAA" ? list[0].locs : [];
    save();
    var got = [];
    var errors = {};
    var chain = Promise.resolve();
    list.forEach(function (s) {
      chain = chain.then(function () {
        return s
          .run(s.locs)
          .then(function (ns) {
            got = got.concat(ns);
            if (s.id !== "FAA") return;
            // The FIRs the nearby aerodromes' NOTAMs name: asked about too,
            // now and from then on (FIR-wide NOTAMs hold most restrictions).
            // With automatic on, every aerodrome asked about (also picked ones) brings its FIR.
            var aero =
              st.picks.auto === false
                ? []
                : s.locs.filter(function (c) {
                    return isAerodrome(c);
                  });
            var learned = N.firsOf(ns, aero);
            var fresh = [];
            Object.keys(learned).forEach(function (c) {
              st.firs[c] = learned[c];
              if (s.locs.indexOf(learned[c]) < 0 && fresh.indexOf(learned[c]) < 0) fresh.push(learned[c]);
            });
            // An aerodrome with no NOTAMs: the FIR its neighbours named.
            var anyFir = learned[Object.keys(learned)[0]];
            aero.forEach(function (c) {
              if (!st.firs[c] && anyFir) st.firs[c] = anyFir;
            });
            if (!fresh.length) return;
            st.locs = st.locs.concat(fresh).slice(0, MAX_LOCS);
            return fetchFaa(fresh).then(function (more) {
              got = got.concat(more);
            });
          })
          .catch(function (e) {
            errors[s.id] = String(e && e.message ? e.message : e).slice(0, 160);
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
        st.list = keep(got, pl.at);
        st.fetchedAt = Date.now();
        st.centre = pl.at;
        st.where = pl.at ? pl.where : "picked";
        st.retryAt = 0;
      } else {
        st.retryAt = Date.now() + RETRY_MS;
      }
      publish();
    });
  }

  /** One of each id (the first source wins), near the place or along the plan; all when there is no place. */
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
    return N.nearby(uniq, c, c ? r : Infinity, now, 400);
  }

  // ------------------------------------------------------------ out to MavCraft

  function publish() {
    draw();
    check();
    preflight();
    save();
  }

  /** What the gadget shows when it has nothing to list, kept up to date between fetches. */
  var lastState = "";
  function publishState() {
    var s = JSON.stringify([waiting(place()), place().where, locationsFor(place().at).all]);
    if (s === lastState) return;
    lastState = s;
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
    var pl = place();
    var age = st.fetchedAt ? Date.now() - st.fetchedAt : null;
    var src = sourcesNow();
    var why = waiting(pl);
    var detail = src.length ? t("updated", { sources: src.join(", "), age: ago(age) }) : t("pfNoSourceHelp");
    if (why && !st.list.length) item = { level: "unknown", value: t("pf_" + why), detail: t("why_" + why) };
    else if (age === null) item = { level: "unknown", value: st.loading ? t("loading") : Object.keys(st.errors).length ? t("pfFailed") : t("pfNoData"), detail: detail };
    else if (st.plan) {
      var f = N.checkRoute(st.list, st.plan);
      var blocks = f.filter(function (x) {
        return x.level === "block";
      });
      if (blocks.length) item = { level: "bad", value: t("pfBlocks", { count: blocks.length }), detail: blocks[0].text };
      else if (f.length) item = { level: "unknown", value: t("pfRoute", { count: f.length }), detail: f[0].text };
      else item = { level: "ok", value: t("pfClear"), detail: detail };
    } else {
      var c = pl.at;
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

  /** The gadget writes picks and refresh requests into the same storage: take the newer. */
  function merge(saved) {
    saved = saved || {};
    var changed = false;
    if (saved.picks && (saved.picks.rev || 0) > (st.picks.rev || 0)) {
      st.picks = { auto: saved.picks.auto !== false, codes: N.locations((saved.picks.codes || []).join(",")), rev: saved.picks.rev };
      changed = true;
    }
    if ((saved.refreshReq || 0) > st.refreshReq) {
      st.refreshReq = saved.refreshReq;
      if (st.refreshReq > st.triedAt) {
        st.retryAt = 0;
        changed = "force";
      }
    }
    return changed;
  }

  var saving = Promise.resolve();
  function save() {
    saving = saving.then(function () {
      return mc.storage
        .get()
        .catch(function () {
          return {};
        })
        .then(function (saved) {
          merge(saved);
          var pl = place();
          var list = st.list.map(slim);
          var out = {
            v: 1,
            list: list,
            fetchedAt: st.fetchedAt,
            centre: st.centre,
            where: st.where,
            now: { where: pl.where, wait: waiting(pl), locs: locationsFor(pl.at).all, radiusKm: radiusM() / 1000, bad: N.badLocations(st.settings.locations) },
            locs: st.locs,
            firs: st.firs,
            picks: st.picks,
            refreshReq: st.refreshReq,
            errors: st.errors,
            sources: st.sources,
            loading: st.loading,
            retryAt: st.retryAt,
            sig: st.sig,
          };
          // The furthest go first when it doesn't fit.
          while (JSON.stringify(out).length > STORAGE_MAX && out.list.length) out.list = out.list.slice(0, Math.floor(out.list.length * 0.8));
          return mc.storage.set(out);
        })
        .catch(function (e) {
          console.warn("NOTAMs: storage", e);
        });
    });
  }

  /** The gadget's picks and Try again, read every few seconds. */
  function watchPicks() {
    mc.storage
      .get()
      .then(function (saved) {
        var c = merge(saved);
        if (c) refresh(c === "force");
      })
      .catch(function () {});
  }

  function watchMap() {
    if (!HOST_OK) return;
    mc.map
      .view()
      .then(function (v) {
        st.mapPos = v && isFinite(v.lat) && isFinite(v.lon) ? [v.lat, v.lon] : st.mapPos;
      })
      .catch(function () {});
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
        st.where = saved.where || "";
        st.locs = saved.locs || [];
        st.firs = saved.firs || {};
        st.sources = saved.sources || [];
        st.sig = saved.sig || "";
        st.refreshReq = saved.refreshReq || 0;
        if (saved.picks) st.picks = { auto: saved.picks.auto !== false, codes: N.locations((saved.picks.codes || []).join(",")), rev: saved.picks.rev || 0 };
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
        st.pos = u.vehicle && v.has_position ? [v.lat, v.lon] : null;
      });
      if (HOST_OK) mc.plan.watch().catch(function () {});
      // Due checks every 30 s; the map's dashed/solid look follows the clock each minute.
      setInterval(function () {
        watchMap();
        refresh(false);
      }, 30000);
      setInterval(watchPicks, 3000);
      setInterval(function () {
        draw();
        preflight();
      }, 60000);
      watchMap();
      setTimeout(function () {
        watchMap();
        refresh(false);
      }, 1500);
    });
  });
})();
