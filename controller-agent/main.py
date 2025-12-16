#!/usr/bin/env python3
import json
import logging
import os
import signal
import sys
import threading
import time
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any, Dict, Optional

try:
    import paho.mqtt.client as mqtt
except Exception:  # pragma: no cover - placeholder for environments without deps
    mqtt = None

try:
    import serial  # type: ignore
except Exception:
    serial = None

CONFIG_PATH = Path('/etc/controller/config.json')
DEFAULT_BROKER = 'mqtt://172.245.63.236:1833'
HEARTBEAT_INTERVAL = 10
TELEMETRY_INTERVAL = 5
ONLINE_TIMEOUT = 30

logging.basicConfig(level=logging.INFO, format='[%(asctime)s] %(levelname)s %(message)s')


def load_machine_id() -> str:
    candidate = Path('/etc/machine-id')
    if candidate.exists():
        try:
            return candidate.read_text().strip()
        except Exception:
            pass
    return f'dev-{int(time.time())}'


def read_config() -> Dict[str, Any]:
    default = {
        'deviceId': load_machine_id(),
        'broker': DEFAULT_BROKER,
        'gpio': {
            'enclosure_sensor': 17,
            'call_button': 27,
            'dry_contact_1': 22,
            'dry_contact_2': 23,
            'beacon': 24,
        },
        'led_board': {'command': None},
        'rtsp': {'streamUrl': None, 'ptz': {'host': None, 'user': None, 'password': None}},
        'mppt': {'port': '/dev/ttyUSB0'},
        'simulate': True,
    }
    try:
        if CONFIG_PATH.exists():
            merged = {**default, **json.loads(CONFIG_PATH.read_text())}
            merged['deviceId'] = merged.get('deviceId') or default['deviceId']
            return merged
    except Exception as exc:
        logging.warning('Failed to read config, using defaults: %s', exc)
    return default


@dataclass
class DeviceState:
    dry_contact_1: bool = False
    dry_contact_2: bool = False
    beacon: bool = False
    enclosure_open: bool = False
    temperature_c: float = 24.0
    gps_lat: float = -31.9523
    gps_lon: float = 115.8613
    mppt: Dict[str, Any] = None
    rtsp_stream: Optional[str] = None

    def __post_init__(self):
        if self.mppt is None:
            self.mppt = {}


class VEDirectReader:
    def __init__(self, port: str, simulate: bool):
        self.port = port
        self.simulate = simulate or serial is None

    def read_once(self) -> Dict[str, Any]:
        if self.simulate:
            return {
                'V': 13.2,
                'I': 4.5,
                'P': 59,
                'VPV': 17.8,
                'PPV': 72,
                'LOAD': 1,
                'H19': 12.3,
                'CS': 3,
                'ERR': 0,
            }
        try:
            with serial.Serial(self.port, 19200, timeout=0.5) as ser:  # type: ignore
                lines = ser.readlines()
            data: Dict[str, Any] = {}
            for raw in lines:
                try:
                    line = raw.decode('utf-8').strip()
                    if not line or '\t' not in line:
                        continue
                    key, value = line.split('\t', 1)
                    data[key] = value
                except Exception:
                    continue
            return data
        except Exception as exc:
            logging.warning('VE.Direct read failed, falling back to simulate: %s', exc)
            self.simulate = True
            return self.read_once()


class ControllerAgent:
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.device_id = config.get('deviceId') or load_machine_id()
        self.state = DeviceState(rtsp_stream=config.get('rtsp', {}).get('streamUrl'))
        self.mppt_reader = VEDirectReader(config.get('mppt', {}).get('port', '/dev/ttyUSB0'), config.get('simulate', False))
        self._stop = threading.Event()
        self.client = None

    def connect_mqtt(self):
        broker_url = self.config.get('broker', DEFAULT_BROKER)
        if not mqtt:
            raise RuntimeError('paho-mqtt not installed')
        client = mqtt.Client(client_id=self.device_id, clean_session=True)
        client.on_connect = self.on_connect
        client.on_message = self.on_message
        client.connect(self._host_from_url(broker_url), self._port_from_url(broker_url))
        self.client = client
        threading.Thread(target=client.loop_forever, daemon=True).start()

    def _host_from_url(self, url: str) -> str:
        if '://' in url:
            return url.split('://', 1)[1].split(':', 1)[0]
        return url

    def _port_from_url(self, url: str) -> int:
        if ':' in url:
            try:
                return int(url.rsplit(':', 1)[1])
            except Exception:
                pass
        return 1883

    def on_connect(self, client, userdata, flags, rc):  # type: ignore
        logging.info('Connected to broker rc=%s', rc)
        cmd_topic = f'fleet/{self.device_id}/cmd/#'
        client.subscribe(cmd_topic)
        logging.info('Subscribed %s', cmd_topic)
        self.publish_config()

    def publish_config(self):
        if not self.client:
            return
        cfg_topic = f'fleet/{self.device_id}/config'
        payload = json.dumps(self.config)
        self.client.publish(cfg_topic, payload=payload, retain=True)

    def on_message(self, client, userdata, msg):  # type: ignore
        topic = msg.topic
        payload = msg.payload.decode('utf-8') if msg.payload else ''
        command = topic.split('/')[-1]
        try:
            data = json.loads(payload) if payload else {}
        except Exception:
            logging.warning('Invalid payload on %s: %s', topic, payload)
            return
        handler = getattr(self, f'cmd_{command}', None)
        if callable(handler):
            handler(data)
        else:
            logging.info('No handler for %s', command)

    def cmd_set_dry_contact(self, data):
        chan = int(data.get('channel', 1))
        state = bool(data.get('state', False))
        if chan == 1:
            self.state.dry_contact_1 = state
        elif chan == 2:
            self.state.dry_contact_2 = state
        logging.info('Set dry contact %s -> %s', chan, state)

    def cmd_set_beacon(self, data):
        self.state.beacon = bool(data.get('state', False))
        logging.info('Beacon -> %s', self.state.beacon)

    def cmd_led_message(self, data):
        text = data.get('text')
        duration = data.get('durationSec', 5)
        cmd = self.config.get('led_board', {}).get('command')
        if cmd:
            os.system(f"{cmd} '{text}' {duration}")
        logging.info('LED message: %s (%ss)', text, duration)

    def cmd_play_voice_preset(self, data):
        preset = int(data.get('presetId', 1))
        path = Path(f'/opt/controller/presets/voice/{preset}.mp3')
        if not path.exists():
            logging.warning('Voice preset missing: %s', path)
            return
        player = 'mpg123'
        if os.system('which mpg123 > /dev/null 2>&1') != 0:
            player = 'aplay'
        os.system(f"{player} '{path}'")

    def cmd_ptz_control(self, data):
        action = data.get('action')
        preset = data.get('preset')
        info = self.config.get('rtsp', {}).get('ptz', {})
        if not info.get('host'):
            logging.info('PTZ stub: %s %s', action, preset)
            return
        try:
            from onvif import ONVIFCamera  # type: ignore

            cam = ONVIFCamera(info['host'], 80, info.get('user'), info.get('password'))
            media_service = cam.create_media_service()
            ptz_service = cam.create_ptz_service()
            profile = media_service.GetProfiles()[0]
            req = ptz_service.create_type('ContinuousMove')
            req.ProfileToken = profile.token
            pan, tilt, zoom = 0, 0, 0
            if action == 'up':
                tilt = 0.5
            elif action == 'down':
                tilt = -0.5
            elif action == 'left':
                pan = -0.5
            elif action == 'right':
                pan = 0.5
            elif action == 'zoom_in':
                zoom = 0.5
            elif action == 'zoom_out':
                zoom = -0.5
            elif action == 'home':
                ptz_service.GotoHomePosition({'ProfileToken': profile.token})
                return
            elif action == 'preset' and preset is not None:
                ptz_service.GotoPreset({'ProfileToken': profile.token, 'PresetToken': str(preset)})
                return
            req.Velocity = {'PanTilt': {'x': pan, 'y': tilt}, 'Zoom': {'x': zoom}}
            ptz_service.ContinuousMove(req)
            time.sleep(0.2)
            ptz_service.Stop({'ProfileToken': profile.token})
        except Exception as exc:
            logging.warning('PTZ control failed: %s', exc)

    def cmd_request_snapshot(self, _data):
        logging.info('Snapshot requested (stub)')

    def cmd_reboot(self, _data):
        logging.info('Reboot requested')
        os.system('sudo reboot')

    def cmd_apply_config(self, data):
        cfg = data.get('config')
        if not cfg:
            return
        try:
            CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
            CONFIG_PATH.write_text(json.dumps(cfg, indent=2))
            logging.info('Config updated, restarting service')
            os.system('sudo systemctl restart controller-agent')
        except Exception as exc:
            logging.error('Failed to apply config: %s', exc)

    def publish_heartbeat(self):
        topic = f'fleet/{self.device_id}/status/heartbeat'
        payload = json.dumps({'deviceId': self.device_id, 'ts': int(time.time()*1000)})
        self.client.publish(topic, payload)

    def publish_telemetry(self):
        mppt = self.mppt_reader.read_once()
        telem = {
            'deviceId': self.device_id,
            'ts': int(time.time()*1000),
            'gps': {'lat': self.state.gps_lat, 'lon': self.state.gps_lon},
            'tempC': self.state.temperature_c,
            'enclosureOpen': self.state.enclosure_open,
            'dryContacts': {'1': self.state.dry_contact_1, '2': self.state.dry_contact_2},
            'beacon': self.state.beacon,
            'mppt': mppt,
            'camera': {'streamUrl': self.state.rtsp_stream},
        }
        topic = f'fleet/{self.device_id}/telemetry'
        self.client.publish(topic, json.dumps(telem))

    def publish_call_button(self):
        topic = f'fleet/{self.device_id}/events/call_button'
        payload = json.dumps({'deviceId': self.device_id, 'ts': int(time.time()*1000)})
        self.client.publish(topic, payload)

    def start(self):
        self.connect_mqtt()
        threading.Thread(target=self._heartbeat_loop, daemon=True).start()
        threading.Thread(target=self._telemetry_loop, daemon=True).start()
        logging.info('Controller agent started for %s', self.device_id)
        signal.signal(signal.SIGTERM, lambda *args: self.stop())
        signal.signal(signal.SIGINT, lambda *args: self.stop())
        while not self._stop.is_set():
            time.sleep(1)

    def stop(self):
        self._stop.set()
        if self.client:
            self.client.disconnect()

    def _heartbeat_loop(self):
        while not self._stop.is_set():
            try:
                self.publish_heartbeat()
            except Exception as exc:
                logging.error('Heartbeat failed: %s', exc)
            time.sleep(HEARTBEAT_INTERVAL)

    def _telemetry_loop(self):
        counter = 0
        while not self._stop.is_set():
            try:
                self.publish_telemetry()
                counter += 1
                # Simulate a call button press every ~60 seconds for demo
                if self.config.get('simulate') and counter % 12 == 0:
                    self.publish_call_button()
            except Exception as exc:
                logging.error('Telemetry failed: %s', exc)
            time.sleep(TELEMETRY_INTERVAL)


def main():
    config = read_config()
    agent = ControllerAgent(config)
    agent.start()


if __name__ == '__main__':
    main()
