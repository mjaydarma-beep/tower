Fleet Simulator
--------------
Publishes dummy heartbeat and telemetry to the MQTT broker so backend/dashboard show data.

Run:
  cd simulator
  npm install
  npm start

Env vars:
  MQTT_URL   (default mqtt://172.245.63.236:1833)
  DEVICES    comma list of device IDs (default "sim-001,sim-002")

What it does:
- Every 5s, sends heartbeat to fleet/<id>/status/heartbeat
- Sends telemetry to fleet/<id>/telemetry with GPS, temp, enclosure, dry contacts, beacon, MPPT, camera placeholder URL

Stop with Ctrl+C.
