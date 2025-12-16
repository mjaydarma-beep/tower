# Fleet Simulator

Publishes dummy heartbeat and telemetry for multiple devices to the MQTT broker so the backend/dashboard can display data.

## Run
```
cd simulator
npm install
npm start
```

Env vars:
- `MQTT_URL` (default mqtt://172.245.63.236:1833)
- `DEVICES` comma list of device IDs (default "sim-001,sim-002")
