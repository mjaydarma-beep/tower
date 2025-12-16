"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const mqtt_1 = __importDefault(require("mqtt"));
const ws_1 = require("ws");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const sqlite3_1 = __importDefault(require("sqlite3"));
const sqlite_1 = require("sqlite");
const PORT = Number(process.env.PORT || 4000);
const MQTT_URL = process.env.MQTT_URL || 'mqtt://172.245.63.236:1833';
const DB_PATH = process.env.DB_PATH || path_1.default.join(process.cwd(), 'data/dev.db');
let db;
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json());
const wss = new ws_1.WebSocketServer({ noServer: true });
const sockets = new Set();
async function initDb() {
    const dataDir = path_1.default.dirname(DB_PATH);
    if (!fs_1.default.existsSync(dataDir))
        fs_1.default.mkdirSync(dataDir, { recursive: true });
    db = await (0, sqlite_1.open)({ filename: DB_PATH, driver: sqlite3_1.default.Database });
    await db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT,
      firstSeen INTEGER,
      lastSeen INTEGER,
      online INTEGER,
      groupId INTEGER,
      lastLat REAL,
      lastLon REAL
    );
    CREATE TABLE IF NOT EXISTS telemetry_latest (
      deviceId TEXT PRIMARY KEY,
      json TEXT,
      updatedAt INTEGER
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deviceId TEXT,
      type TEXT,
      json TEXT,
      createdAt INTEGER
    );
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE
    );
    CREATE TABLE IF NOT EXISTS device_group (
      deviceId TEXT,
      groupId INTEGER,
      PRIMARY KEY(deviceId, groupId)
    );
  `);
    await seedGroups();
}
async function seedGroups() {
    const defaults = ['Cottesloe Beach', 'Scarborough Beach', 'City Beach', 'Trigg Beach', 'Mullaloo Beach'];
    for (const name of defaults) {
        await db.run(`INSERT OR IGNORE INTO groups(name) VALUES(?)`, name);
    }
}
function startMqtt() {
    const client = mqtt_1.default.connect(MQTT_URL);
    client.on('connect', () => {
        console.log('MQTT connected');
        client.subscribe(['fleet/+/status/#', 'fleet/+/telemetry', 'fleet/+/events/#']);
    });
    client.on('message', async (topic, payload) => {
        const parts = topic.split('/');
        const deviceId = parts[1];
        if (!deviceId)
            return;
        if (topic.endsWith('/telemetry')) {
            await handleTelemetry(deviceId, payload);
        }
        else if (topic.includes('/status/')) {
            await handleHeartbeat(deviceId);
        }
        else if (topic.includes('/events/call_button')) {
            await handleEvent(deviceId, 'call_button', payload);
        }
    });
    return client;
}
async function handleHeartbeat(deviceId) {
    const ts = Date.now();
    await db.run(`INSERT INTO devices(id, firstSeen, lastSeen, online)
     VALUES(?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET lastSeen = excluded.lastSeen, online = 1`, deviceId, ts, ts);
    broadcast({ type: 'online', deviceId, ts });
}
async function handleTelemetry(deviceId, payload) {
    const ts = Date.now();
    let json;
    try {
        json = JSON.parse(payload.toString());
    }
    catch (e) {
        console.error('Bad telemetry', e);
        return;
    }
    await db.run(`INSERT INTO devices(id, firstSeen, lastSeen, online, lastLat, lastLon)
     VALUES(?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET lastSeen=excluded.lastSeen, online=1, lastLat=excluded.lastLat, lastLon=excluded.lastLon`, deviceId, ts, ts, json.gps?.lat, json.gps?.lon);
    await db.run(`INSERT INTO telemetry_latest(deviceId, json, updatedAt)
     VALUES(?, ?, ?)
     ON CONFLICT(deviceId) DO UPDATE SET json=excluded.json, updatedAt=excluded.updatedAt`, deviceId, JSON.stringify(json), ts);
    broadcast({ type: 'telemetry', deviceId, telemetry: json, ts });
}
async function handleEvent(deviceId, type, payload) {
    const ts = Date.now();
    let json = {};
    try {
        json = JSON.parse(payload.toString());
    }
    catch (e) {
        json = { raw: payload.toString() };
    }
    await db.run(`INSERT INTO events(deviceId, type, json, createdAt) VALUES(?, ?, ?, ?)`, deviceId, type, JSON.stringify(json), ts);
    broadcast({ type: 'event', eventType: type, deviceId, data: json, ts });
}
function broadcast(message) {
    const data = JSON.stringify(message);
    sockets.forEach((ws) => {
        if (ws.readyState === ws.OPEN)
            ws.send(data);
    });
}
function scheduleOfflineCheck() {
    setInterval(async () => {
        const threshold = Date.now() - 30000;
        const rows = await db.all(`SELECT id, lastSeen, online FROM devices`);
        for (const row of rows) {
            const shouldBeOffline = row.lastSeen < threshold;
            if (shouldBeOffline && row.online) {
                await db.run(`UPDATE devices SET online=0 WHERE id=?`, row.id);
                broadcast({ type: 'offline', deviceId: row.id });
            }
        }
    }, 10000);
}
async function routes(mqttClient) {
    app.get('/api/devices', async (_req, res) => {
        const devices = await db.all(`SELECT * FROM devices`);
        for (const d of devices) {
            const telem = await db.get(`SELECT json, updatedAt FROM telemetry_latest WHERE deviceId=?`, d.id);
            d.telemetry = telem ? JSON.parse(telem.json) : null;
        }
        res.json(devices);
    });
    app.get('/api/devices/:id', async (req, res) => {
        const device = await db.get(`SELECT * FROM devices WHERE id=?`, req.params.id);
        if (!device)
            return res.sendStatus(404);
        const telem = await db.get(`SELECT json, updatedAt FROM telemetry_latest WHERE deviceId=?`, device.id);
        device.telemetry = telem ? JSON.parse(telem.json) : null;
        res.json(device);
    });
    app.post('/api/devices/:id/command', (req, res) => {
        const id = req.params.id;
        const { command, payload } = req.body;
        if (!command)
            return res.status(400).json({ error: 'command required' });
        const topic = `fleet/${id}/cmd/${command}`;
        mqttClient.publish(topic, JSON.stringify(payload || {}));
        res.json({ ok: true });
    });
    app.get('/api/groups', async (_req, res) => {
        const groups = await db.all(`SELECT * FROM groups`);
        res.json(groups);
    });
    app.post('/api/groups', async (req, res) => {
        const { name } = req.body;
        if (!name)
            return res.status(400).json({ error: 'name required' });
        await db.run(`INSERT OR IGNORE INTO groups(name) VALUES(?)`, name);
        res.json({ ok: true });
    });
    app.post('/api/groups/:groupId/devices/:id', async (req, res) => {
        await db.run(`INSERT OR IGNORE INTO device_group(deviceId, groupId) VALUES(?, ?)`, req.params.id, req.params.groupId);
        await db.run(`UPDATE devices SET groupId=? WHERE id=?`, req.params.groupId, req.params.id);
        res.json({ ok: true });
    });
    app.post('/api/devices/:id/config', (req, res) => {
        const id = req.params.id;
        const topic = `fleet/${id}/config`;
        mqttClient.publish(topic, JSON.stringify(req.body), { retain: true });
        res.json({ ok: true });
    });
}
async function bootstrap() {
    await initDb();
    const mqttClient = startMqtt();
    await routes(mqttClient);
    const server = app.listen(PORT, () => {
        console.log(`API on :${PORT}`);
    });
    server.on('upgrade', (request, socket, head) => {
        if (request.url === '/ws') {
            wss.handleUpgrade(request, socket, head, (ws) => {
                sockets.add(ws);
                ws.on('close', () => sockets.delete(ws));
            });
        }
    });
    scheduleOfflineCheck();
}
bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
});
