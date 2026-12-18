// Everything MavCraft gives a plugin is on window.mavcraft. Each call is
// checked against the permissions in plugin.toml.
(function () {
  "use strict";
  var mc = window.mavcraft;
  var alt = document.getElementById("alt");
  var mode = document.getElementById("mode");

  mc.ready.then(function (info) {
    // info.units.alt is "m" or "ft": show heights the way the pilot chose.
    var feet = info.units && info.units.alt === "ft";
    mc.telemetry.subscribe(["alt_rel", "mode", "has_position"], function (u) {
      var v = u.values;
      if (!u.vehicle || typeof v.alt_rel !== "number") {
        alt.textContent = "–";
        mode.textContent = "No drone";
        return;
      }
      alt.textContent = feet ? Math.round(v.alt_rel * 3.28084) + " ft" : v.alt_rel.toFixed(1) + " m";
      mode.textContent = v.mode || "–";
    });
  });
})();
