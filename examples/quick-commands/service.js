// The service page: no window, runs in MavCraft's main window while the
// plugin is on. Every command the pilot picks arrives here as a "command"
// event. Each call below is checked against the plugin's permissions.
const mc = window.mavcraft;

const S = {
  en: {
    higher: "Return {alt} m higher over the trees",
    noParam: "This drone has no return altitude parameter",
    box: "A 60 m survey box around the spot you picked",
    where: "{where}",
    vehicle: "Drone {id}",
    sent: "Proposal ready: press Review",
  },
  nb: {
    higher: "Returner {alt} m høyere over trærne",
    noParam: "Denne dronen har ingen parameter for returhøyde",
    box: "En kartleggingsrute på 60 m rundt stedet du valgte",
    where: "{where}",
    vehicle: "Drone {id}",
    sent: "Forslaget er klart: trykk Gjennomgå",
  },
};
const say = (key, vars) => mc.t(S, key, vars);

// About 30 m north and east of a point, in degrees.
const STEP = 0.00027;

async function returnHigher() {
  // ArduPilot 4.7 renamed RTL_ALT (cm) to RTL_ALT_M (m). Ask for both;
  // the one this drone doesn't have comes back as null.
  const v = await mc.params.get(["RTL_ALT", "RTL_ALT_M"]);
  // 10 m higher, and at least 30 m; the note says how much higher it really is.
  const metres = (m) => Math.round(m * 10) / 10;
  if (typeof v.RTL_ALT_M === "number") {
    const to = Math.max(30, v.RTL_ALT_M + 10);
    await mc.params.propose({ RTL_ALT_M: to }, say("higher", { alt: metres(to - v.RTL_ALT_M) }));
  } else if (typeof v.RTL_ALT === "number") {
    const to = Math.max(3000, v.RTL_ALT + 1000);
    await mc.params.propose({ RTL_ALT: to }, say("higher", { alt: metres((to - v.RTL_ALT) / 100) }));
  } else {
    return mc.notify(say("noParam"), "warn");
  }
  mc.notify(say("sent"), "ok");
}

async function boxHere(at) {
  // MAV_CMD numbers: 22 takeoff, 16 waypoint, 20 return to launch.
  // frame 3 (above home) unless given. The pilot reviews it in Plan;
  // only their Write sends it to the drone.
  const { lat, lon } = at;
  await mc.mission.propose(
    [
      { command: 22, lat, lon, alt: 20 },
      { command: 16, lat: lat + STEP, lon: lon - STEP, alt: 25 },
      { command: 16, lat: lat + STEP, lon: lon + STEP, alt: 25 },
      { command: 16, lat: lat - STEP, lon: lon + STEP, alt: 25 },
      { command: 16, lat: lat - STEP, lon: lon - STEP, alt: 25 },
      { command: 20, lat: 0, lon: 0, alt: 0 },
    ],
    say("box"),
  );
  mc.notify(say("sent"), "ok");
}

mc.on("command", (c) => {
  // c.at: { lat, lon } from a map's menu; c.vehicle: the system id from a
  // vehicle's menu; both null from Ctrl+K.
  const run = {
    "return-higher": () => returnHigher(),
    "box-here": () => (c.at ? boxHere(c.at) : null),
    where: () => {
      const where = c.at
        ? `${c.at.lat.toFixed(5)}, ${c.at.lon.toFixed(5)}`
        : c.vehicle !== null
          ? say("vehicle", { id: c.vehicle })
          : "Ctrl+K";
      return mc.notify(say("where", { where }), "info");
    },
  }[c.id];
  if (run) Promise.resolve(run()).catch((e) => mc.notify(String(e.message || e), "error"));
});
