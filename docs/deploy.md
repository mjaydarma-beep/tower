# Deploy Notes

## Laptop / Dev
- Backend: `cd backend && npm install && npm run dev` (requires MQTT broker reachable at mqtt://172.245.63.236:1833).
- Dashboard: `cd dashboard && npm install && npm run dev` with `.env` pointing to backend (`VITE_API_URL`, `VITE_WS_URL`).
- Agent: `cd controller-agent && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && python main.py`.

## Hostinger VPS quick start
- Install Node 20 and Python 3.11.
- `git clone` repo, run backend build `npm ci && npm run build && node dist/index.js` behind `pm2` or `systemd`.
- Expose ports 4000 (API/ws) and 1833 (MQTT) or point to managed broker.
- SQLite is stored in `backend/data/dev.db`; mount persistent storage or swap to Postgres for 1000+ devices.

## Scaling
- MQTT fan-in for 1000 devices is small (~few msgs/sec each); use dedicated broker with persistence and authentication.
- Move from SQLite to Postgres and add Redis cache for WebSocket fan-out if load grows.
- Run backend behind nginx with TLS and WebSocket proxying.
