// Simple cockpit: the same page is a gadget in the Fly view or, when the
// pilot turns it on, the whole Fly view. info.view tells which.
const mc = window.mavcraft;
const $ = (id) => document.getElementById(id);

const S = {
  en: { alt: "Height", spd: "Speed", bat: "Battery", gps: "GPS", none: "No drone", armed: "Armed", disarmed: "Disarmed", sats: "{n} sats" },
  nb: { alt: "Høyde", spd: "Fart", bat: "Batteri", gps: "GPS", none: "Ingen drone", armed: "Armert", disarmed: "Ikke armert", sats: "{n} sat." },
};
const say = (key, vars) => mc.t(S, key, vars);

let units = { alt: "m", speed: "m/s" };

// Telemetry comes in metres and m/s; show it in the pilot's units.
function alt(m) {
  return units.alt === "ft" ? `${Math.round(m * 3.28084)} ft` : `${m.toFixed(1)} m`;
}
function speed(ms) {
  const f = { "km/h": 3.6, kn: 1.94384, mph: 2.23694 }[units.speed];
  return f ? `${(ms * f).toFixed(0)} ${units.speed}` : `${ms.toFixed(1)} m/s`;
}

function labels() {
  for (const k of ["alt", "spd", "bat", "gps"]) $(`l-${k}`).textContent = say(k);
}

mc.ready.then((info) => {
  units = info.units;
  // Bigger numbers when shown in place of the Fly view.
  if (info.view === "fly") document.body.style.fontSize = "18px";
  labels();
  mc.on("lang", labels);
  mc.telemetry.subscribe(["alt_rel", "groundspeed", "battery_remaining", "battery_voltage", "gps_sats", "mode", "armed"], (u) => {
    const v = u.values;
    $("who").textContent = u.vehicle ? u.vehicle.name : say("none");
    $("mode").textContent = v.mode ?? "–";
    $("armed").textContent = v.armed ? say("armed") : say("disarmed");
    $("alt").textContent = typeof v.alt_rel === "number" ? alt(v.alt_rel) : "–";
    $("spd").textContent = typeof v.groundspeed === "number" ? speed(v.groundspeed) : "–";
    $("bat").textContent =
      typeof v.battery_remaining === "number" && v.battery_remaining >= 0
        ? `${v.battery_remaining}%`
        : typeof v.battery_voltage === "number"
          ? `${v.battery_voltage.toFixed(1)} V`
          : "–";
    $("gps").textContent = typeof v.gps_sats === "number" ? say("sats", { n: v.gps_sats }) : "–";
  });
});
