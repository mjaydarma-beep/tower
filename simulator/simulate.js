import mqtt from "mqtt";

const MQTT_URL = process.env.MQTT_URL || "mqtt://172.245.63.236:1833";
const deviceIds = (process.env.DEVICES || "sim-001,sim-002").split(",").map((d) => d.trim()).filter(Boolean);
const client = mqtt.connect(MQTT_URL);

client.on("connect", () => {
  console.log("Simulator connected to", MQTT_URL);
});

// Fremantle beach area positions
const baseCoords = [
  { lat: -32.0569, lon: 115.7439 },
  { lat: -32.0495, lon: 115.7430 },
];

function publishAll() {
  const now = Date.now();
  deviceIds.forEach((id, idx) => {
    const coord = baseCoords[idx % baseCoords.length];
    const lat = coord.lat;
    const lon = coord.lon;
    client.publish(
      `fleet/${id}/status/heartbeat`,
      JSON.stringify({ deviceId: id, ts: now })
    );
    client.publish(
      `fleet/${id}/telemetry`,
      JSON.stringify({
        deviceId: id,
        ts: now,
        gps: { lat, lon },
        tempC: 22 + Math.random() * 5,
        enclosureOpen: Math.random() > 0.8,
        dryContacts: { 1: Math.random() > 0.5, 2: Math.random() > 0.5 },
        beacon: Math.random() > 0.7,
        mppt: {
          V: +(13 + Math.random()).toFixed(2),
          I: +(4 + Math.random()).toFixed(2),
          P: +(60 + Math.random() * 5).toFixed(1),
          VPV: +(17 + Math.random()).toFixed(2),
          PPV: +(72 + Math.random() * 5).toFixed(1),
          CS: 3,
          ERR: 0,
          LOAD: Math.random() > 0.3 ? 1 : 0,
        },
        camera: { streamUrl: "https://example.com/rtsp-placeholder" }
      })
    );
  });
}

setInterval(publishAll, 5000);
publishAll();
