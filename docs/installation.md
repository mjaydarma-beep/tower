# Installation & Run Guide (All Components)

MQTT broker: mqtt://172.245.63.236:1833

## Prereqs
- Node.js 20+, npm
- Python 3.11+
- SQLite (bundled) or Postgres if you scale later
- (Agent on Pi) Raspberry Pi OS Lite, network access, sudo, mpg123 or aplay for audio

## Controller Agent (Pi)
1) `sudo apt-get update && sudo apt-get install -y python3 python3-venv python3-pip mpg123 aplay git`
2) Clone repo: `git clone <repo> && cd tower`
3) Install + service: `sudo bash controller-agent/install_pi.sh`
4) Edit `/etc/controller/config.json` for RTSP/PTZ credentials, LED command, GPIO overrides.
5) Restart if changed: `sudo systemctl restart controller-agent`
6) Logs: `journalctl -u controller-agent -f`

## Backend (API + MQTT + WS)
1) `cd backend`
2) `npm install`
3) Copy env: `cp .env.example .env` and edit if needed (MQTT_URL, PORT, DB_PATH)
4) Dev: `npm run dev`
5) Prod build: `npm run build && npm start`

## Dashboard (React + Vite)
1) `cd dashboard`
2) `npm install`
3) `cp .env.example .env` and set `VITE_API_URL` + `VITE_WS_URL` to backend
4) Dev: `npm run dev`
5) Build: `npm run build` (output in `dist/`)

## Broker & Topics
- Broker: mqtt://172.245.63.236:1833
- Topics:
  - fleet/<deviceId>/status/heartbeat
  - fleet/<deviceId>/telemetry
  - fleet/<deviceId>/events/call_button
  - fleet/<deviceId>/cmd/<commandName>
  - fleet/<deviceId>/config (retain=true)

## Scaling Notes (1000 devices)
- Use dedicated MQTT broker with authentication + persistence.
- Backend: move SQLite to Postgres and consider Redis for WS fan-out.
- Run backend behind nginx (TLS) with systemd/pm2.
- Monitor offline detection: 30s timeout; adjust if needed.
