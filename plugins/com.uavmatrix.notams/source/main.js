// NOTAMs: the list gadget. The service page fetches and keeps the NOTAMs
// in storage; this reads them every few seconds and shows them with a
// 24-hour strip, filters and a card per NOTAM.
//
//   gadget   this gadget and its filter (saved with the layout)
//   storage  the NOTAMs the service page keeps; the locations picked here
//            and Try again go back to it the same way
(function () {
  "use strict";
  var mc = window.mavcraft;
  var N = window.notam;
  var AERO = N.aerodromes(window.NOTAM_AERODROMES);
  var t = function (k, v) {
    return mc.t(window.NOTAM_STRINGS, k, v);
  };

  var FILTERS = ["all", "restricted", "drone", "warning", "obstacle", "aerodrome"];
  var HOURS = 24;
  var el = {
    filters: document.getElementById("filters"),
    where: document.getElementById("where"),
    main: document.getElementById("main"),
    strip: document.getElementById("strip"),
    list: document.getElementById("list"),
    picker: document.getElementById("picker"),
    foot: document.getElementById("foot"),
  };
  var st = { filter: "all", data: null, open: null, json: "", picking: false, query: "" };

  function nameOf(code) {
    for (var i = 0; i < AERO.length; i++) if (AERO[i].code === code) return AERO[i].name;
    return "";
  }
  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(cls, text, onClick) {
    var b = make("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function hhmm(ms) {
    return new Date(ms).toLocaleTimeString(mc.info ? mc.info.lang : undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  }
  function day(ms) {
    return new Date(ms).toLocaleDateString(mc.info ? mc.info.lang : undefined, { day: "numeric", month: "short" });
  }
  function when(n, now) {
    if (N.activeAt(n, now)) return n.to == null ? t("perm") : t("until", { time: n.to - now < 86400000 ? hhmm(n.to) : day(n.to) });
    return n.from - now < 86400000 ? t("from", { time: hhmm(n.from) }) : t("fromDay", { day: day(n.from) });
  }
  function km(m) {
    if (m == null) return "";
    if (m === 0) return t("here");
    return m < 10000 ? (m / 1000).toFixed(1) + " km" : Math.round(m / 1000) + " km";
  }

  function shown() {
    var list = (st.data && st.data.list) || [];
    return st.filter === "all"
      ? list
      : list.filter(function (n) {
          return n.category === st.filter || (st.filter === "restricted" && n.category === "other" && n.severity !== "info");
        });
  }

  function renderFilters() {
    el.filters.innerHTML = "";
    var list = (st.data && st.data.list) || [];
    // Nothing to filter (or the picker is open): no chips, no time strip.
    el.filters.style.visibility = list.length && !st.picking ? "" : "hidden";
    el.strip.hidden = !list.length;
    FILTERS.forEach(function (f) {
      var n =
        f === "all"
          ? list.length
          : list.filter(function (x) {
              return x.category === f;
            }).length;
      if (f !== "all" && !n) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "mc-chip f" + (st.filter === f ? " on" : "");
      b.textContent = t("f_" + f) + " " + n;
      b.addEventListener("click", function () {
        st.filter = f;
        mc.gadget.setConfig({ filter: f }).catch(function () {});
        render();
      });
      el.filters.appendChild(b);
    });
  }

  /** The 24-hour strip: hour ticks and a "now" line. */
  function renderStrip(now) {
    el.strip.innerHTML = "";
    for (var h = 0; h <= HOURS; h += 6) {
      var tick = document.createElement("span");
      tick.className = "tick";
      tick.style.left = (h / HOURS) * 100 + "%";
      tick.textContent = h === 0 ? t("now") : hhmm(now + h * 3600000);
      el.strip.appendChild(tick);
    }
  }

  /** A NOTAM's time in force within the next 24 hours, as a bar. */
  function bar(n, now) {
    var a = Math.max(now, n.from == null ? now : n.from);
    var b = Math.min(now + HOURS * 3600000, n.to == null ? Infinity : n.to);
    var d = document.createElement("div");
    d.className = "bar";
    if (b <= a) return d;
    var i = document.createElement("i");
    i.style.left = ((a - now) / (HOURS * 36000)).toFixed(2) + "%";
    i.style.width = Math.max(1.5, (b - a) / (HOURS * 36000)).toFixed(2) + "%";
    i.style.background = N.colour(n);
    d.appendChild(i);
    return d;
  }

  /** Why the list is empty, with a way out where there is one. */
  function renderEmpty() {
    var d = st.data;
    var now = (d && d.now) || {};
    var box = make("div", "empty");
    var title = "";
    var body = "";
    var act = null;
    var errs = d ? Object.keys(d.errors || {}) : [];
    if (now.wait) {
      title = t("pf_" + now.wait);
      body = t("why_" + now.wait);
      if (now.wait === "noPlace" || now.wait === "noAerodrome") act = button("mc-btn primary", t("pickLocations"), openPicker);
    } else if (d && d.loading) {
      title = t("loading");
      body = (now.locs || []).length ? t("asking", { locs: now.locs.join(", ") }) : "";
    } else if (errs.length && !d.fetchedAt) {
      title = t("pfFailed");
      body = errs
        .map(function (s) {
          return t("failed", { source: s, error: d.errors[s] });
        })
        .join(" · ");
      act = button("mc-btn", t("tryAgain"), tryAgain);
    } else if (d && d.fetchedAt) {
      title = t("emptyTitle");
      body = d.where && d.where !== "picked" ? t("emptyNear", { km: now.radiusKm || 30, where: t("w_" + d.where), locs: (d.locs || []).join(", ") }) : t("emptyPicked", { locs: (d.locs || []).join(", ") });
    } else {
      title = t("loading");
    }
    box.appendChild(make("div", "e-title", title));
    if (body) box.appendChild(make("div", "e-body mc-dim", body));
    if (act) box.appendChild(act);
    el.list.appendChild(box);
  }

  function renderList(now) {
    el.list.innerHTML = "";
    var list = shown();
    if (!list.length) {
      renderEmpty();
      return;
    }
    list.slice(0, 150).forEach(function (n) {
      var row = document.createElement("div");
      row.className = "row sev-" + n.severity + (N.activeAt(n, now) ? "" : " later") + (st.open === n.id ? " open" : "");
      var head = document.createElement("button");
      head.type = "button";
      head.className = "head";
      var dot = document.createElement("i");
      dot.className = "dot";
      dot.style.background = N.colour(n);
      var name = document.createElement("span");
      name.className = "name";
      name.textContent = N.summary(n);
      var meta = document.createElement("span");
      meta.className = "meta mc-num";
      meta.textContent = when(n, now) + (n.distanceM != null ? " · " + km(n.distanceM) : "");
      head.appendChild(dot);
      head.appendChild(name);
      head.appendChild(meta);
      head.addEventListener("click", function () {
        st.open = st.open === n.id ? null : n.id;
        render();
      });
      row.appendChild(head);
      row.appendChild(bar(n, now));
      if (st.open === n.id) {
        var card = document.createElement("div");
        card.className = "card";
        var l1 = document.createElement("div");
        l1.className = "mc-num";
        l1.textContent = n.id + " · " + (n.location || n.fir || "") + " · " + N.limits(n);
        var l2 = document.createElement("div");
        l2.className = "mc-num mc-dim";
        l2.textContent = N.window(n) + (n.schedule ? " (" + n.schedule + ")" : "");
        var l3 = document.createElement("div");
        l3.className = "text";
        l3.textContent = n.text;
        var l4 = document.createElement("div");
        l4.className = "mc-dim";
        l4.textContent = (n.shape ? "" : t("noArea") + " · ") + n.source;
        [l1, l2, l3, l4].forEach(function (x) {
          card.appendChild(x);
        });
        row.appendChild(card);
      }
      el.list.appendChild(row);
    });
  }

  function renderFoot(now) {
    var d = st.data;
    if (!d) {
      el.foot.textContent = "";
      return;
    }
    var parts = [];
    var ok = (d.sources || []).filter(function (s) {
      return !(d.errors || {})[s];
    });
    if (d.loading) parts.push(t("loading"));
    else if (d.fetchedAt && ok.length) {
      var min = Math.round((now - d.fetchedAt) / 60000);
      parts.push(t("updated", { sources: ok.join(", "), age: min < 1 ? t("justNow") : min < 120 ? t("minAgo", { min: min }) : t("hAgo", { h: Math.round(min / 60) }) }));
      if (d.where) parts.push(t("w_" + d.where));
    }
    // With nothing listed, the error is already the list's message.
    if (shown().length || d.fetchedAt)
      Object.keys(d.errors || {}).forEach(function (s) {
        parts.push(t("failed", { source: s, error: d.errors[s] }));
      });
    el.foot.textContent = parts.join(" · ");
    el.foot.title = el.foot.textContent;
    el.foot.className = "foot mc-dim" + (Object.keys(d.errors || {}).length ? " err" : "");
  }

  /** The chip at the top right: where NOTAMs are looked for; opens the picker. */
  function renderWhere() {
    var d = st.data || {};
    var now = d.now || {};
    var locs = now.locs || [];
    el.where.textContent = st.picking ? t("done") : locs.length ? (locs.length > 2 ? locs.slice(0, 2).join(", ") + " +" + (locs.length - 2) : locs.join(", ")) : t("pickLocations");
    el.where.title = locs.length ? t("lookingAt", { locs: locs.join(", ") }) : t("pickLocations");
    el.where.className = "where mc-chip" + (st.picking ? " on" : now.wait ? " warn" : "");
    el.where.hidden = now.wait === "update";
  }

  function picks() {
    var p = (st.data && st.data.picks) || {};
    return { auto: p.auto !== false, codes: (p.codes || []).slice(), rev: p.rev || 0 };
  }

  /** Locations go to the service page through storage (it reads them every few seconds). */
  function savePicks(p) {
    p.rev = Date.now();
    var want = p.rev;
    function write() {
      return mc.storage.get().then(function (d) {
        d = d && d.v === 1 ? d : { v: 1, list: [] };
        d.picks = p;
        st.data = d;
        render();
        return mc.storage.set(d);
      });
    }
    // The service page may write between our read and write: check, and write again.
    write()
      .then(function () {
        setTimeout(function () {
          mc.storage.get().then(function (d) {
            if (!d || !d.picks || d.picks.rev !== want) write().catch(function () {});
          });
        }, 1500);
      })
      .catch(function () {});
  }

  function tryAgain() {
    mc.storage
      .get()
      .then(function (d) {
        d = d && d.v === 1 ? d : { v: 1, list: [] };
        d.refreshReq = Date.now();
        d.loading = true;
        st.data = d;
        render();
        return mc.storage.set(d);
      })
      .catch(function () {});
  }

  function openPicker() {
    st.picking = true;
    render();
    var q = el.picker.querySelector("input");
    if (q) q.focus();
  }

  function renderPicker() {
    el.main.hidden = st.picking;
    el.picker.hidden = !st.picking;
    if (!st.picking) return;
    var focused = document.activeElement && document.activeElement.tagName === "INPUT";
    el.picker.innerHTML = "";
    var d = st.data || {};
    var now = d.now || {};
    var p = picks();

    // Automatic: nearby aerodromes and their FIR.
    var auto = make("label", "auto");
    var box = document.createElement("input");
    box.type = "checkbox";
    box.checked = p.auto;
    box.addEventListener("change", function () {
      p.auto = box.checked;
      savePicks(p);
    });
    auto.appendChild(box);
    var txt = make("span", "");
    txt.appendChild(make("span", "", t("auto")));
    txt.appendChild(make("span", "mc-dim sub", t("autoHelp", { km: now.radiusKm || 30 })));
    auto.appendChild(txt);
    el.picker.appendChild(auto);

    var chips = make("div", "chips");
    var manual = p.codes;
    (now.locs || []).forEach(function (c) {
      if (manual.indexOf(c) >= 0) return;
      var chip = make("span", "mc-chip pick autoc", c);
      chip.title = nameOf(c) || t("fir");
      chips.appendChild(chip);
    });
    manual.forEach(function (c) {
      var chip = make("span", "mc-chip pick man", c + " ");
      chip.title = nameOf(c) || t("fir");
      var x = button("x", "×", function () {
        p.codes = p.codes.filter(function (y) {
          return y !== c;
        });
        savePicks(p);
      });
      x.setAttribute("aria-label", t("remove", { code: c }));
      chip.appendChild(x);
      chips.appendChild(chip);
    });
    if (!chips.childNodes.length) chips.appendChild(make("span", "mc-dim", t("noneYet")));
    el.picker.appendChild(chips);
    if ((now.bad || []).length) el.picker.appendChild(make("div", "bad", t("ignored", { codes: now.bad.join(", ") })));

    var input = document.createElement("input");
    input.type = "search";
    input.className = "search";
    input.placeholder = t("searchHint");
    input.value = st.query;
    input.addEventListener("input", function () {
      st.query = input.value;
      renderResults(res, p);
    });
    el.picker.appendChild(input);
    var res = make("div", "results");
    el.picker.appendChild(res);
    renderResults(res, p);
    if (focused) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function renderResults(res, p) {
    res.innerHTML = "";
    var q = st.query.trim();
    if (!q) {
      res.appendChild(make("div", "mc-dim hint", t("searchHelp")));
      return;
    }
    var hits = N.searchAerodromes(AERO, q, 30);
    var code = q.toUpperCase();
    // A FIR (or any code not in the list) can be added by its code.
    if (/^[A-Z]{4}$/.test(code) && !hits.some(function (a) { return a.code === code; })) hits.unshift({ code: code, name: t("addCode") });
    if (!hits.length) res.appendChild(make("div", "mc-dim hint", t("noMatch")));
    hits.forEach(function (a) {
      var have = p.codes.indexOf(a.code) >= 0;
      var row = button("res" + (have ? " have" : ""), "", function () {
        if (have) p.codes = p.codes.filter(function (y) { return y !== a.code; });
        else if (p.codes.length < 20) p.codes.push(a.code);
        savePicks(p);
      });
      row.appendChild(make("span", "code mc-num", a.code));
      var nm = make("span", "nm", a.name);
      if (a.town && a.name.indexOf(a.town) < 0) nm.appendChild(make("span", "mc-dim", " · " + a.town));
      row.appendChild(nm);
      row.appendChild(make("span", "tick", have ? "✓" : "+"));
      res.appendChild(row);
    });
  }

  function render() {
    var now = Date.now();
    renderFilters();
    renderWhere();
    renderPicker();
    if (!st.picking) {
      renderStrip(now);
      renderList(now);
    }
    renderFoot(now);
  }

  function poll() {
    mc.storage
      .get()
      .then(function (d) {
        var json = JSON.stringify(d || null);
        if (json === st.json) return;
        st.json = json;
        st.data = d && d.v === 1 ? d : null;
        render();
      })
      .catch(function () {});
  }

  mc.ready.then(function (info) {
    var cfg = (info.gadget && info.gadget.config) || {};
    if (FILTERS.indexOf(cfg.filter) >= 0) st.filter = cfg.filter;
    mc.on("config", function (c) {
      if (c && FILTERS.indexOf(c.filter) >= 0) st.filter = c.filter;
      render();
    });
    mc.on("lang", render);
    el.where.addEventListener("click", function () {
      st.picking = !st.picking;
      if (!st.picking) st.query = "";
      render();
    });
    render();
    poll();
    setInterval(poll, 4000);
    // The strip and the times move with the clock.
    setInterval(render, 60000);
  });
})();
