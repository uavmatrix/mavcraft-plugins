// NOTAMs: the list gadget. The service page fetches and keeps the NOTAMs
// in storage; this reads them every few seconds and shows them with a
// 24-hour strip, filters and a card per NOTAM.
//
//   gadget   this gadget and its filter (saved with the layout)
//   storage  the NOTAMs the service page keeps
(function () {
  "use strict";
  var mc = window.mavcraft;
  var N = window.notam;
  var t = function (k, v) {
    return mc.t(window.NOTAM_STRINGS, k, v);
  };

  var FILTERS = ["all", "restricted", "drone", "warning", "obstacle", "aerodrome"];
  var HOURS = 24;
  var el = { filters: document.getElementById("filters"), strip: document.getElementById("strip"), list: document.getElementById("list"), foot: document.getElementById("foot") };
  var st = { filter: "all", data: null, open: null, json: "" };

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

  function renderList(now) {
    el.list.innerHTML = "";
    var list = shown();
    if (!list.length) {
      var p = document.createElement("div");
      p.className = "empty mc-dim";
      var d = st.data;
      p.textContent = !d || (!d.fetchedAt && !d.loading) ? t("noSource") : d.loading && !d.fetchedAt ? t("loading") : t("empty");
      el.list.appendChild(p);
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
    }
    Object.keys(d.errors || {}).forEach(function (s) {
      parts.push(t("failed", { source: s, error: d.errors[s] }));
    });
    el.foot.textContent = parts.join(" · ");
    el.foot.title = el.foot.textContent;
    el.foot.className = "foot mc-dim" + (Object.keys(d.errors || {}).length ? " err" : "");
  }

  function render() {
    var now = Date.now();
    renderFilters();
    renderStrip(now);
    renderList(now);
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
    render();
    poll();
    setInterval(poll, 4000);
    // The strip and the times move with the clock.
    setInterval(render, 60000);
  });
})();
