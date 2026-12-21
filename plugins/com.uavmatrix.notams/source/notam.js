// NOTAMs: reading NOTAMs and checking a route against them. Kept apart from
// the pages so it can be tested with `node --test` (notam.test.js). No
// MavCraft calls in here.
//
// A NOTAM in ICAO format:
//   A1234/26 NOTAMN
//   Q) ENOR/QRTCA/IV/BO/W/000/004/5955N01045E005
//   A) ENOR B) 2612201000 C) 2612221800
//   D) 1000-1800
//   E) TEMPO RESTRICTED AREA EN R102 ACTIVATED ...
//   F) SFC G) 400FT AGL
// Q) is FIR / Q-code / traffic / purpose / scope / lower FL / upper FL /
// centre and radius in NM (999 = the whole FIR).
(function (root) {
  "use strict";

  var NM = 1852;
  var FT = 0.3048;
  /** Circles wider than this (NM) are a FIR or a region: listed, not drawn or checked by shape. */
  var MAX_RADIUS_NM = 100;

  // ------------------------------------------------------------ coordinates

  /**
   * Every coordinate in a text, as [lat, lon]: 5955N01045E, 595530N0104512E,
   * 595530.5N0104512.25E (degrees, minutes, seconds; seconds may have decimals).
   */
  function coords(text) {
    var out = [];
    var re = /(\d{2})(\d{2})(\d{2}(?:\.\d+)?)?\s?([NS])\s?(\d{3})(\d{2})(\d{2}(?:\.\d+)?)?\s?([EW])/g;
    var m;
    while ((m = re.exec(text))) {
      var lat = +m[1] + +m[2] / 60 + (m[3] ? +m[3] / 3600 : 0);
      var lon = +m[5] + +m[6] / 60 + (m[7] ? +m[7] / 3600 : 0);
      if (lat > 90 || lon > 180 || +m[2] >= 60 || +m[6] >= 60) continue;
      out.push([m[4] === "S" ? -lat : lat, m[8] === "W" ? -lon : lon]);
    }
    return out;
  }

  /** A circle as a ring of [lat, lon]. */
  function circle(c, radiusM, n) {
    n = n || 48;
    var out = [];
    var dLat = radiusM / 111320;
    var dLon = radiusM / (111320 * Math.max(0.01, Math.cos((c[0] * Math.PI) / 180)));
    for (var i = 0; i <= n; i++) {
      var a = (i / n) * 2 * Math.PI;
      out.push([c[0] + dLat * Math.sin(a), c[1] + dLon * Math.cos(a)]);
    }
    return out;
  }

  // ------------------------------------------------------------ heights

  /**
   * A height from items F/G or the Q-line: { ft, ref } with ref "agl", "amsl"
   * or "fl" (FL numbers as feet); SFC and GND are 0 ft AGL; UNL is null ft.
   */
  function height(s) {
    if (s == null) return null;
    s = String(s).toUpperCase().replace(/\s+/g, " ").trim();
    if (!s) return null;
    if (/^(SFC|GND)\b/.test(s)) return { ft: 0, ref: "agl" };
    if (/^UNL/.test(s)) return { ft: null, ref: "amsl" };
    var fl = /^FL\s?(\d{1,3})/.exec(s);
    if (fl) return { ft: +fl[1] * 100, ref: "fl" };
    var m = /^(\d+(?:\.\d+)?)\s?(FT|F|M)?\s?(AGL|AMSL|MSL|SFC|GND)?/.exec(s);
    if (!m) return null;
    var v = +m[1];
    var ft = m[2] === "M" ? v / FT : v;
    var ref = m[3] === "AGL" || m[3] === "SFC" || m[3] === "GND" ? "agl" : "amsl";
    return { ft: Math.round(ft), ref: ref };
  }

  function heightText(h) {
    if (!h) return "?";
    if (h.ft === null) return "UNL";
    if (h.ft === 0 && h.ref === "agl") return "SFC";
    if (h.ref === "fl") return "FL" + ("00" + Math.round(h.ft / 100)).slice(-3);
    return h.ft + " FT " + (h.ref === "agl" ? "AGL" : "AMSL");
  }

  // ------------------------------------------------------------ times

  /** YYMMDDhhmm (UTC) to ms; PERM and missing are null. */
  function stamp(s) {
    var m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(s || "").trim());
    if (!m) return null;
    return Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }

  /** An ISO time or YYMMDDhhmm to ms. */
  function anyTime(s) {
    if (s == null || s === "") return null;
    if (typeof s === "number") return s;
    var iso = Date.parse(s);
    if (!isNaN(iso) && /\d{4}-\d{2}-\d{2}/.test(s)) return iso;
    return stamp(s);
  }

  // ------------------------------------------------------------ categories

  /**
   * What a NOTAM is about, from its Q-code (2nd and 3rd letters) and text:
   * "restricted" (prohibited, restricted, danger and reserved airspace,
   * temporary restrictions), "drone" (drone flights or a drone ban),
   * "warning" (parachuting, exercises, balloons, fireworks...), "obstacle",
   * "aerodrome" (runways, lights, services) or "other".
   */
  function category(qcode, text) {
    var q = String(qcode || "").toUpperCase().replace(/^Q/, "");
    var subj = q.slice(0, 2);
    var t = String(text || "").toUpperCase();
    var drone = /\b(UAS|UAV|RPAS|DRONES?|UNMANNED)\b/.test(t) || subj === "WU";
    if (drone) return "drone";
    if (/^R[ADMOPRT]/.test(subj)) return "restricted";
    if (subj[0] === "W") return "warning";
    if (subj === "OB" || subj === "OL") return "obstacle";
    if (/^[FMLAIPNCS]/.test(subj)) return "aerodrome";
    return "other";
  }

  /** Whether the text says flights are not allowed there. */
  function bans(text) {
    return /\b(PROHIBITED|PROHIBITION|NOT (BE )?PERMITTED|NOT ALLOWED|BANNED|NO FLY|RESTRICTED)\b/.test(String(text || "").toUpperCase());
  }

  /**
   * How much a NOTAM matters to a drone on its route: "block" (prohibited or
   * restricted airspace, a drone ban), "caution" (danger areas, warnings,
   * other drone flights) or "info" (obstacles, aerodromes, the rest).
   */
  function severity(n) {
    var subj = String(n.qcode || "").toUpperCase().replace(/^Q/, "").slice(0, 2);
    if (n.category === "restricted") return subj === "RD" || subj === "RM" ? "caution" : "block";
    if (n.category === "drone") return bans(n.text) ? "block" : "caution";
    if (n.category === "warning") return "caution";
    return "info";
  }

  // ------------------------------------------------------------ parsing

  function item(text, letter, next) {
    var re = new RegExp("(?:^|\\s)" + letter + "\\)\\s*([\\s\\S]*?)(?=\\s(?:" + next + ")\\)|$)");
    var m = re.exec(text);
    return m ? m[1].trim() : "";
  }

  /**
   * One NOTAM from its ICAO text, with times and the source given apart
   * when the feed has them. Null when it has no id.
   * Returns { id, source, fir, qcode, category, severity, text, from, to,
   *   schedule, lower, upper, centre, radiusNm, shape: { kind: "circle"|"polygon", ring } | null }.
   */
  function parse(raw, extra) {
    extra = extra || {};
    var text = String(raw || "").replace(/\r/g, "");
    var idm = /\b([A-Z]\d{4}\/\d{2})\b/.exec(text);
    var id = extra.id || (idm ? idm[1] : "");
    if (!id) return null;
    var q = item(text, "Q", "A");
    var qp = q.split("/").map(function (x) {
      return x.trim();
    });
    var qcode = extra.qcode || qp[1] || "";
    var e = extra.e != null ? String(extra.e) : item(text, "E", "F|G");
    var f = extra.f != null ? extra.f : item(text, "F", "G");
    var g = extra.g != null ? extra.g : item(text, "G", "Z");
    var lower = height(f) || (qp[5] && /^\d{3}$/.test(qp[5]) ? (qp[5] === "000" ? { ft: 0, ref: "agl" } : { ft: +qp[5] * 100, ref: "fl" }) : null);
    var upper = height(g) || (qp[6] && /^\d{3}$/.test(qp[6]) ? (qp[6] === "999" ? { ft: null, ref: "amsl" } : { ft: +qp[6] * 100, ref: "fl" }) : null);
    var qc = qp[7] ? /^(\d{4}[NS]\d{5}[EW])(\d{3})?$/.exec(qp[7]) : null;
    var centre = extra.centre || (qc ? coords(qc[1])[0] : null) || null;
    var radiusNm = extra.radiusNm != null ? extra.radiusNm : qc && qc[2] ? +qc[2] : null;
    var from = anyTime(extra.from) || stamp(item(text, "B", "C"));
    var cText = item(text, "C", "D|E");
    var to = anyTime(extra.to) || stamp(cText);
    var n = {
      id: id,
      source: extra.source || "",
      fir: qp[0] || extra.fir || "",
      location: extra.location || item(text, "A", "B"),
      qcode: qcode,
      text: e.replace(/\s+/g, " ").trim().slice(0, 1200),
      from: from,
      to: to,
      estimated: /EST/.test(cText),
      schedule: item(text, "D", "E").replace(/\s+/g, " ").slice(0, 200),
      lower: lower,
      upper: upper,
      centre: centre,
      radiusNm: radiusNm,
      shape: null,
    };
    n.category = category(qcode, n.text);
    n.severity = severity(n);
    n.shape = shapeOf(n);
    return n;
  }

  /**
   * Where a NOTAM applies: a polygon from item E when it lists a closed area
   * (three or more points), a circle from E ("RADIUS 2NM" or "2NM RADIUS"
   * with one centre), else the Q-line's circle; none when that is a FIR.
   */
  function shapeOf(n) {
    var t = n.text.toUpperCase();
    var pts = coords(t);
    var r = /(\d+(?:\.\d+)?)\s?(NM|KM|M)\s+RADIUS|RADIUS\s+(?:OF\s+)?(\d+(?:\.\d+)?)\s?(NM|KM|M)\b/.exec(t);
    if (r) {
      var v = +(r[1] || r[3]);
      var u = r[2] || r[4];
      var metres = u === "NM" ? v * NM : u === "KM" ? v * 1000 : v;
      var c = pts[0] || n.centre;
      if (c && metres > 0 && metres <= MAX_RADIUS_NM * NM) return { kind: "circle", centre: c, radiusM: metres, ring: circle(c, metres) };
    }
    if (pts.length >= 3) {
      var ring = pts.slice();
      var a = ring[0];
      var b = ring[ring.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) ring.push(a);
      return { kind: "polygon", ring: ring };
    }
    if (n.centre && n.radiusNm != null && n.radiusNm > 0 && n.radiusNm <= MAX_RADIUS_NM) {
      var m2 = n.radiusNm * NM;
      return { kind: "circle", centre: n.centre, radiusM: m2, ring: circle(n.centre, m2) };
    }
    return null;
  }

  // ------------------------------------------------------------ feeds

  /** NOTAMs from the ICAO API's realtime list (JSON array). */
  function fromIcao(json) {
    if (!Array.isArray(json)) throw new Error(json && json.message ? String(json.message) : "the ICAO API answered with no list");
    var out = [];
    for (var i = 0; i < json.length; i++) {
      var r = json[i] || {};
      var n = parse(r.all || r.message || "", {
        id: r.id,
        source: "ICAO",
        qcode: r.Qcode ? "Q" + String(r.Qcode).replace(/^Q/, "") : undefined,
        location: r.location,
        from: r.startdate,
        to: r.enddate,
      });
      if (n) out.push(n);
    }
    return out;
  }

  function tag(xml, name) {
    var m = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">").exec(xml);
    return m ? unxml(m[1]) : "";
  }
  function unxml(s) {
    return s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .trim();
  }

  /** NOTAMs from the UK's pre-flight bulletin (NATS PIB.xml). */
  function fromNats(xml) {
    xml = String(xml || "");
    if (!/<Notam[\s>]/.test(xml)) throw new Error("no NOTAMs in the UK bulletin");
    var out = [];
    var seen = {};
    var re = /<Notam(?:\s[^>]*)?>([\s\S]*?)<\/Notam>/g;
    var m;
    while ((m = re.exec(xml))) {
      var x = m[1];
      var id = tag(x, "NOF") || (tag(x, "Series") + tag(x, "Number") + "/" + tag(x, "Year"));
      if (!/^[A-Z]\d+\/\d{2}$/.test(id) || seen[id]) continue;
      seen[id] = true;
      var c = coords(tag(x, "Coordinates"))[0] || null;
      var r = tag(x, "Radius");
      var q = tag(x, "QLine");
      var code23 = tag(q, "Code23") || "";
      var code45 = tag(q, "Code45") || "";
      var n = parse(id, {
        id: id,
        source: "NATS",
        qcode: code23 ? "Q" + code23 + code45 : "",
        e: tag(x, "ItemE"),
        f: tag(x, "ItemF"),
        g: tag(x, "ItemG"),
        location: tag(x, "ItemA") || tag(x, "Location"),
        centre: c,
        radiusNm: r && !isNaN(+r) ? +r : null,
        from: stamp(tag(x, "StartValidity")),
        to: stamp(tag(x, "EndValidity")),
      });
      if (n) out.push(n);
    }
    return out;
  }

  // ------------------------------------------------------------ geometry

  function inRing(ring, lat, lon) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var ay = ring[i][0],
        ax = ring[i][1],
        by = ring[j][0],
        bx = ring[j][1];
      if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  /** Metres between two [lat, lon] (flat earth, fine at these distances). */
  function dist(a, b) {
    var k = Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
    var dy = (b[0] - a[0]) * 111320;
    var dx = (b[1] - a[1]) * 111320 * k;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function inside(shape, p) {
    if (!shape) return false;
    if (shape.kind === "circle") return dist(shape.centre, p) <= shape.radiusM;
    return inRing(shape.ring, p[0], p[1]);
  }

  /** Distance from a point to a NOTAM's area (0 inside), metres; null without one. */
  function distanceTo(n, p) {
    if (!n.shape) return n.centre ? Math.max(0, dist(n.centre, p) - (n.radiusNm || 0) * NM) : null;
    if (inside(n.shape, p)) return 0;
    if (n.shape.kind === "circle") return dist(n.shape.centre, p) - n.shape.radiusM;
    var best = Infinity;
    var r = n.shape.ring;
    for (var i = 1; i < r.length; i++) best = Math.min(best, segDist(p, r[i - 1], r[i]));
    return best;
  }

  function segDist(p, a, b) {
    var k = Math.cos((p[0] * Math.PI) / 180) * 111320;
    var ax = (a[1] - p[1]) * k,
      ay = (a[0] - p[0]) * 111320,
      bx = (b[1] - p[1]) * k,
      by = (b[0] - p[0]) * 111320;
    var dx = bx - ax,
      dy = by - ay;
    var t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    var x = ax + t * dx,
      y = ay + t * dy;
    return Math.sqrt(x * x + y * y);
  }

  // ------------------------------------------------------------ time and height checks

  /** Whether a NOTAM is in force at some time in [a, b] (ms). Item D schedules are not read: the whole B-C window counts. */
  function overlapsTime(n, a, b) {
    if (n.from != null && n.from > b) return false;
    if (n.to != null && n.to < a) return false;
    return true;
  }

  function activeAt(n, t) {
    return overlapsTime(n, t, t);
  }

  /** Whether a point at amsl / agl metres (either may be null) is between the NOTAM's lower and upper limits. */
  function withinHeight(n, amsl, agl) {
    var lo = n.lower;
    var hi = n.upper;
    var at = function (h) {
      if (!h || h.ft === null) return null;
      var m = h.ft * FT;
      if (h.ref === "agl") return agl == null ? null : { v: agl, lim: m };
      return amsl == null ? null : { v: amsl, lim: m };
    };
    var a = at(lo);
    if (a && a.v < a.lim) return false;
    var b = at(hi);
    if (b && b.v > b.lim) return false;
    return true;
  }

  // ------------------------------------------------------------ the route

  /**
   * NOTAMs that touch a planned route, as Plan findings: a point of the path
   * inside the area at a height between its limits while it is in force
   * (from the plan's start to its end; an hour when the plan can't be timed).
   * `plan` is MavCraft's "plan" event. Worst first, at most 50.
   */
  function checkRoute(list, plan, t) {
    t = t || function (k) {
      return k;
    };
    if (!plan || !plan.path || !plan.path.length) return [];
    var start = plan.start;
    var end = start + (plan.duration != null ? plan.duration : 3600) * 1000;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n.shape || !overlapsTime(n, start, end)) continue;
      var hit = null;
      for (var j = 0; j < plan.path.length; j++) {
        var p = plan.path[j];
        if (!inside(n.shape, [p.lat, p.lon])) continue;
        // In force at the time the drone is there (when the plan is timed).
        var when = start + p.t * 1000;
        if (plan.duration != null && !activeAt(n, when)) continue;
        if (!withinHeight(n, p.amsl, p.agl)) continue;
        hit = { p: p, when: when };
        break;
      }
      if (!hit) continue;
      out.push({
        level: n.severity,
        text: n.id + " · " + summary(n),
        detail: limits(n) + " · " + timeWindow(n),
        at: { lat: hit.p.lat, lon: hit.p.lon },
        id: n.id,
      });
    }
    var rank = { block: 0, caution: 1, info: 2 };
    out.sort(function (a, b) {
      return rank[a.level] - rank[b.level];
    });
    return out.slice(0, 50);
  }

  /** The first words of item E, for a title. */
  /**
   * A short title: item E up to its first full stop or position, without a
   * trailing "WI 2NM RADIUS OF" or "PSN", at most about 60 characters.
   */
  function summary(n) {
    var s = n.text.replace(/\s+/g, " ").trim();
    var cut = s.search(/\.\s|\d{4,6}(?:\.\d+)?[NS]\s?\d{5,7}(?:\.\d+)?[EW]/);
    var head = (cut > 8 ? s.slice(0, cut) : s).replace(/[\s.,:;-]+$/, "");
    head = head.replace(/\s+(?:(?:WI|WITHIN)\b.*|PSN|AT|OF)$/, "").trim() || s;
    return head.length > 62 ? head.slice(0, 60).replace(/\s+\S*$/, "") + "…" : head;
  }

  function limits(n) {
    return heightText(n.lower) + " – " + heightText(n.upper);
  }

  function utc(ms) {
    if (ms == null) return "PERM";
    var d = new Date(ms);
    var p = function (x) {
      return ("0" + x).slice(-2);
    };
    return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + "Z";
  }

  function timeWindow(n) {
    return utc(n.from) + " – " + utc(n.to) + (n.estimated ? " EST" : "");
  }

  // ------------------------------------------------------------ the map

  var COLORS = { restricted: "#ef4444", drone: "#a855f7", warning: "#f59e0b", obstacle: "#eab308", aerodrome: "#38bdf8", other: "#94a3b8" };

  /** A NOTAM's colour: red for what blocks a flight, else its category's. */
  function colour(n) {
    return n.severity === "block" ? COLORS.restricted : COLORS[n.category] || COLORS.other;
  }

  /**
   * A GeoJSON FeatureCollection of the NOTAMs with an area, for MavCraft's
   * live map layer: colour by category (red for what blocks a flight), dashed when not in force now, the
   * card text in `description`. `show(category)` picks the categories drawn.
   */
  function geojson(list, now, show) {
    var features = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n.shape || (show && !show(n.category))) continue;
      if (n.to != null && n.to < now) continue;
      var c = colour(n);
      var live = activeAt(n, now);
      var props = {
        name: n.id + " · " + summary(n),
        description: [limits(n), timeWindow(n) + (n.schedule ? " (" + n.schedule + ")" : ""), n.text, n.source].filter(Boolean).join("\n"),
        stroke: c,
        "stroke-width": n.severity === "block" ? 2.5 : 1.8,
        fill: c,
        "fill-opacity": live ? (n.severity === "block" ? 0.22 : 0.14) : 0.06,
      };
      if (!live) props["stroke-dasharray"] = "6 4";
      features.push({
        type: "Feature",
        properties: props,
        geometry: {
          type: "Polygon",
          coordinates: [
            n.shape.ring.map(function (p) {
              return [Math.round(p[1] * 1e6) / 1e6, Math.round(p[0] * 1e6) / 1e6];
            }),
          ],
        },
      });
    }
    return { type: "FeatureCollection", features: features };
  }

  // ------------------------------------------------------------ keeping them

  /**
   * The NOTAMs worth keeping around a point: not ended, area within
   * `radiusM` (NOTAMs with no area: their FIR's are kept when `fir` lists
   * it), worst and nearest first, at most `max`.
   */
  function nearby(list, at, radiusM, now, max) {
    var rank = { block: 0, caution: 1, info: 2 };
    var keep = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (n.to != null && n.to < now) continue;
      var d = at ? distanceTo(n, at) : null;
      if (at && d !== null && d > radiusM) continue;
      keep.push({ n: n, d: d === null ? Infinity : d });
    }
    keep.sort(function (a, b) {
      return rank[a.n.severity] - rank[b.n.severity] || a.d - b.d;
    });
    return keep.slice(0, max || 400).map(function (k) {
      k.n.distanceM = isFinite(k.d) ? Math.round(k.d) : null;
      return k.n;
    });
  }

  /** The UK bulletin is only worth reading near the UK. */
  function nearUk(p) {
    return !!p && p[0] > 49 && p[0] < 61.5 && p[1] > -11 && p[1] < 3;
  }

  /** ICAO location codes from a setting ("ENOR, engm enzv"). */
  function locations(s) {
    var out = [];
    String(s || "")
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .forEach(function (x) {
        if (/^[A-Z]{4}$/.test(x) && out.indexOf(x) < 0) out.push(x);
      });
    return out.slice(0, 20);
  }

  function icaoUrl(key, locs) {
    return "https://applications.icao.int/dataservices/api/notams-realtime-list?api_key=" + encodeURIComponent(key) + "&format=json&criticality=&locations=" + encodeURIComponent(locs.join(","));
  }

  var NATS_URL = "https://pibs.nats.co.uk/operational/pibs/PIB.xml";

  var api = {
    coords: coords,
    circle: circle,
    height: height,
    heightText: heightText,
    stamp: stamp,
    category: category,
    severity: severity,
    parse: parse,
    fromIcao: fromIcao,
    fromNats: fromNats,
    inside: inside,
    distanceTo: distanceTo,
    activeAt: activeAt,
    overlapsTime: overlapsTime,
    withinHeight: withinHeight,
    checkRoute: checkRoute,
    summary: summary,
    limits: limits,
    window: timeWindow,
    geojson: geojson,
    nearby: nearby,
    nearUk: nearUk,
    locations: locations,
    icaoUrl: icaoUrl,
    NATS_URL: NATS_URL,
    COLORS: COLORS,
    colour: colour,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.notam = api;
})(this);
