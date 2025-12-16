import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchDevices, fetchGroups, sendCommand } from './api';
import { Device, DeviceTelemetry } from './types';

const wsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const onlineIcon = (online: number | undefined) =>
  L.divIcon({
    className: 'device-dot',
    html: `<span style="background:${online ? '#22c55e' : '#ef4444'};"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });

interface LogItem {
  ts: string;
  message: string;
}

export default function App() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState<Device | null>(null);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  const [activeGroup, setActiveGroup] = useState<number | 'all'>('all');
  const [search, setSearch] = useState('');
  const mapRef = useRef<L.Map | null>(null);
  const markerRefs = useRef<Record<string, L.Marker>>({});

  useEffect(() => {
    fetchDevices().then(setDevices);
    fetchGroups().then(setGroups).catch(() => setGroups([]));
    const ws = new WebSocket(wsUrl);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'telemetry') {
        setDevices((prev) => {
          const next = [...prev];
          const idx = next.findIndex((d) => d.id === msg.deviceId);
          const payload: Device = {
            id: msg.deviceId,
            telemetry: msg.telemetry,
            lastSeen: msg.ts,
            online: 1,
            lastLat: msg.telemetry?.gps?.lat,
            lastLon: msg.telemetry?.gps?.lon,
          };
          if (idx === -1) next.push(payload);
          else next[idx] = { ...next[idx], ...payload };
          return next;
        });
      } else if (msg.type === 'online') {
        setDevices((prev) => prev.map((d) => (d.id === msg.deviceId ? { ...d, online: 1, lastSeen: msg.ts } : d)));
      } else if (msg.type === 'offline') {
        setDevices((prev) => prev.map((d) => (d.id === msg.deviceId ? { ...d, online: 0 } : d)));
      } else if (msg.type === 'event' && msg.eventType === 'call_button') {
        logEvent(`Call button: ${msg.deviceId}`);
      }
    };
    return () => ws.close();
  }, []);

  const positions = useMemo(() => {
    const filtered = devices.filter((d) => {
      const matchesGroup = activeGroup === 'all' || d.groupId === activeGroup;
      const term = search.toLowerCase();
      const matchesSearch =
        !term ||
        d.id.toLowerCase().includes(term) ||
        (d.name || '').toLowerCase().includes(term);
      return matchesGroup && matchesSearch;
    });
    return filtered
      .map((d) => {
        const gps = d.telemetry?.gps;
        const lat = gps?.lat ?? d.lastLat;
        const lon = gps?.lon ?? d.lastLon;
        if (lat === undefined || lon === undefined) return null;
        return { device: d, position: [lat, lon] as [number, number] };
      })
      .filter(Boolean) as { device: Device; position: [number, number] }[];
  }, [devices]);

  const center =
    positions[0]?.position ||
    (selected
      ? [
          selected.telemetry?.gps?.lat ?? selected.lastLat ?? -32.0535,
          selected.telemetry?.gps?.lon ?? selected.lastLon ?? 115.7435,
        ]
      : [-32.0535, 115.7435]);

  function logEvent(message: string) {
    const ts = new Date().toLocaleTimeString();
    setLogs((prev) => [{ ts, message }, ...prev].slice(0, 30));
  }

  function focusDevice(device: Device) {
    const lat = device.telemetry?.gps?.lat ?? device.lastLat;
    const lon = device.telemetry?.gps?.lon ?? device.lastLon;
    if (lat === undefined || lon === undefined) return;
      mapRef.current?.flyTo([lat, lon], 14, { duration: 0.25 });
      const mk = markerRefs.current[device.id];
      if (mk) {
        mk.openPopup();
        const mapHeight = mapRef.current?.getSize().y || window.innerHeight * 0.6;
        // Place marker very high so popup nears the top edge
        const offsetY = Math.min(140, Math.max(60, Math.round(mapHeight * 0.08)));
        setTimeout(() => {
          mapRef.current?.panBy([0, -offsetY]);
        }, 160);
      }
    }

  function openControlOverlay(device: Device) {
    setSelected(device);
    setOverlayOpen(true);
    focusDevice(device);
  }

  function closeOverlay() {
    setOverlayOpen(false);
  }

  function handleCommand(name: string, payload: Record<string, unknown> = {}) {
    if (!selected) return;
    sendCommand(selected.id, name, payload);
    logEvent(`Command: ${name} -> ${selected.id}`);
  }

  function renderPopup(device: Device) {
    const telem = device.telemetry as DeviceTelemetry | undefined;
    const gps = telem?.gps;
    const signal = 3;
    const bars = Array.from({ length: 4 }).map((_, i) => (
      <span key={i} className="signal-bar" style={{ background: i < signal ? '#22c55e' : '#4b5563' }} />
    ));
    const mppt = telem?.mppt;
    const mpptRows = mppt
      ? Object.keys(mppt).map((k) => (
          <div className="row" key={k}>
            <span>{k}</span>
            <span>{String(mppt[k])}</span>
          </div>
        ))
      : null;
    return (
      <div className="popup">
        <div className="row">
          <strong>{device.name || device.id}</strong>
          <span style={{ color: device.online ? '#22c55e' : '#ef4444' }}>{device.online ? 'Online' : 'Offline'}</span>
        </div>
        <div className="row">
          <span>GPS</span>
          <span>{gps ? `${gps.lat.toFixed(4)}, ${gps.lon.toFixed(4)}` : 'n/a'}</span>
        </div>
        <div className="row">
          <span>Temp</span>
          <span>{telem?.tempC ?? '-'} C</span>
        </div>
        <div className="row">
          <span>Signal</span>
          <span className="signal-bars">{bars}</span>
        </div>
        {mppt && (
          <div style={{ marginTop: 6 }}>
            <div className="row">
              <strong>MPPT</strong>
              <span />
            </div>
            {mpptRows}
          </div>
        )}
        <div className="btns">
          <button className="btn primary" onClick={() => openControlOverlay(device)}>
            Fullscreen control
          </button>
          <button className="btn" onClick={() => handleCommand('led_message', { text: 'Alert', durationSec: 10 })}>
            LED board
          </button>
          <button className="btn" onClick={() => handleCommand('play_voice_preset', { presetId: 1 })}>
            Loudspeaker
          </button>
          <button className="btn" onClick={() => handleCommand('request_snapshot')}>
            Snapshot
          </button>
        </div>
        {telem?.camera?.streamUrl && (
          <div className="preview-wrap">
            <div className="preview-box">
              <iframe title="cctv" src={telem.camera.streamUrl} className="preview-iframe" allowFullScreen />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="page">
      <div className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="logo">BG</div>
          <div>
            <div className="title">Beach Guard Tower Network</div>
            <div className="subtitle">Fremantle AU · Prototype</div>
          </div>
        </div>
        <div className="pill">
          <span className="pill-dot" />
          Live feed
        </div>
      </div>
      <div className="shell">
        <div className="sidebar">
          <div className="label">Towers</div>
          <input
            className="search"
            placeholder="Search towers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="chips">
            <div className={`chip ${activeGroup === 'all' ? 'active' : ''}`} onClick={() => setActiveGroup('all')}>
              All
            </div>
            {groups.map((g) => (
              <div key={g.id} className={`chip ${activeGroup === g.id ? 'active' : ''}`} onClick={() => setActiveGroup(g.id)}>
                {g.name}
              </div>
            ))}
          </div>
          <div className="list">
            {devices
              .filter((d) => {
                const matchesGroup = activeGroup === 'all' || d.groupId === activeGroup;
                const term = search.toLowerCase();
                const matchesSearch =
                  !term ||
                  d.id.toLowerCase().includes(term) ||
                  (d.name || '').toLowerCase().includes(term);
                return matchesGroup && matchesSearch;
              })
              .map((t) => {
              const lat = t.telemetry?.gps?.lat ?? t.lastLat;
              const lon = t.telemetry?.gps?.lon ?? t.lastLon;
              const groupName = groups.find((g) => g.id === t.groupId)?.name || 'Ungrouped';
              return (
                <div
                  key={t.id}
                  className={`item ${selected?.id === t.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelected(t);
                    focusDevice(t);
                  }}
                >
                  <div>
                    <div>{t.name || t.id}</div>
                    <div className="meta">
                      {groupName} · {lat !== undefined && lon !== undefined ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : 'No GPS'}
                    </div>
                  </div>
                  <div className={`dot ${t.online ? 'on' : 'off'}`} />
                </div>
              );
            })}
          </div>
        </div>
        <div className="main">
          <div className="mapcard">
            <MapContainer
              center={center as [number, number]}
              zoom={13}
              scrollWheelZoom
              className="map"
              whenCreated={(map) => {
                mapRef.current = map;
              }}
            >
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              {positions.map(({ device, position }) => (
                <Marker
                  position={position}
                  icon={onlineIcon(device.online)}
                  key={device.id}
                  eventHandlers={{
                    click: () => {
                      setSelected(device);
                      focusDevice(device);
                    },
                  }}
                  ref={(ref) => {
                    if (ref) markerRefs.current[device.id] = ref;
                  }}
                >
                  <Popup autoPan autoPanPadding={[80, 260]} offset={[0, 20]}>
                    {renderPopup(device)}
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
          </div>
          <div className="card">
            <div className="ctitle">Recent events (WS + local)</div>
            <div className="logs">{logs.length === 0 ? 'No events yet.' : logs.map((l, idx) => <div key={idx}>[{l.ts}] {l.message}</div>)}</div>
          </div>
        </div>
      </div>

      <div className={`overlay ${overlayOpen ? 'open' : ''}`} id="overlay">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="title">{selected?.name || selected?.id || 'Tower'}</div>
              <div className="subtitle">
                {selected?.telemetry?.gps
                  ? `${selected.telemetry.gps.lat.toFixed(4)}, ${selected.telemetry.gps.lon.toFixed(4)}`
                  : selected?.lastLat !== undefined && selected?.lastLon !== undefined
                  ? `${selected.lastLat.toFixed(4)}, ${selected.lastLon.toFixed(4)}`
                  : 'No GPS'}{' '}
                · {selected?.online ? 'Online' : 'Offline'}
              </div>
            </div>
            <button className="small-btn" onClick={closeOverlay}>
              Close
            </button>
          </div>
          <div className="controls">
            <div className="tile">
              <h4>Status</h4>
              <div className="grid-btns">
                <div className="meta">Temp: {selected?.telemetry?.tempC ?? '-'} C</div>
                <div className="meta">Enclosure: {selected?.telemetry?.enclosureOpen ? 'Open' : 'Closed'}</div>
                <div className="meta">Beacon: {selected?.telemetry?.beacon ? 'On' : 'Off'}</div>
                <div className="meta">
                  Dry 1: {selected?.telemetry?.dryContacts?.['1'] ? 'On' : 'Off'} | Dry 2:{' '}
                  {selected?.telemetry?.dryContacts?.['2'] ? 'On' : 'Off'}
                </div>
              </div>
            </div>
            <div className="tile">
              <h4>PTZ</h4>
              <div className="grid-btns">
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'up' })}>
                  Up
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'down' })}>
                  Down
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'left' })}>
                  Left
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'right' })}>
                  Right
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'zoom_in' })}>
                  Zoom in
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'zoom_out' })}>
                  Zoom out
                </button>
                <button className="small-btn" onClick={() => handleCommand('ptz_control', { action: 'home' })}>
                  Home
                </button>
              </div>
            </div>
            <div className="tile">
              <h4>CCTV</h4>
              {selected?.telemetry?.camera?.streamUrl ? (
                <div className="preview-box">
                  <iframe title="cctv-full" src={selected.telemetry.camera.streamUrl} className="preview-iframe" allowFullScreen />
                </div>
              ) : (
                <div className="meta">Stream URL not set</div>
              )}
            </div>
            <div className="tile">
              <h4>Voice</h4>
              <div className="grid-btns">
                {[1, 2, 3].map((i) => (
                  <button key={i} className="small-btn primary" onClick={() => handleCommand('play_voice_preset', { presetId: i })}>
                    Preset {i}
                  </button>
                ))}
              </div>
            </div>
            <div className="tile">
              <h4>LED</h4>
              <div className="grid-btns">
                <button className="small-btn" onClick={() => handleCommand('led_message', { text: 'Assist', durationSec: 10 })}>
                  Assist
                </button>
                <button className="small-btn" onClick={() => handleCommand('led_message', { text: 'Evacuate', durationSec: 10 })}>
                  Evacuate
                </button>
                <button className="small-btn" onClick={() => handleCommand('led_message', { text: 'All clear', durationSec: 10 })}>
                  All clear
                </button>
              </div>
            </div>
            <div className="tile">
              <h4>Outputs</h4>
              <div className="grid-btns">
                <button
                  className="small-btn"
                  onClick={() =>
                    handleCommand('set_dry_contact', { channel: 1, state: !selected?.telemetry?.dryContacts?.['1'] })
                  }
                >
                  Dry 1 {selected?.telemetry?.dryContacts?.['1'] ? 'Off' : 'On'}
                </button>
                <button
                  className="small-btn"
                  onClick={() =>
                    handleCommand('set_dry_contact', { channel: 2, state: !selected?.telemetry?.dryContacts?.['2'] })
                  }
                >
                  Dry 2 {selected?.telemetry?.dryContacts?.['2'] ? 'Off' : 'On'}
                </button>
                <button
                  className="small-btn"
                  onClick={() => handleCommand('set_beacon', { state: !selected?.telemetry?.beacon })}
                >
                  Beacon {selected?.telemetry?.beacon ? 'Off' : 'On'}
                </button>
              </div>
            </div>
            <div className="tile">
              <h4>MPPT</h4>
              <div className="logs">
                {selected?.telemetry?.mppt
                  ? Object.entries(selected.telemetry.mppt).map(([k, v]) => (
                      <div key={k}>
                        {k}: {String(v)}
                      </div>
                    ))
                  : 'No MPPT data'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
