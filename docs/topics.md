# MQTT Topics

```
fleet/<deviceId>/status/heartbeat
fleet/<deviceId>/telemetry
fleet/<deviceId>/events/call_button
fleet/<deviceId>/cmd/<commandName>
fleet/<deviceId>/config (retain=true)
```

## Heartbeat
Example:
```
{
  "deviceId": "pi-123",
  "ts": 1710000000000
}
```

## Telemetry
```
{
  "deviceId": "pi-123",
  "ts": 1710000000500,
  "gps": { "lat": -31.9523, "lon": 115.8613 },
  "tempC": 24.1,
  "enclosureOpen": false,
  "dryContacts": { "1": false, "2": true },
  "beacon": false,
  "mppt": { "V": 13.2, "I": 4.5, "P": 60 },
  "camera": { "streamUrl": "rtsp://..." }
}
```

## Call Button Event
```
{
  "deviceId": "pi-123",
  "ts": 1710000006000
}
```

## Commands
Examples:
- set_dry_contact `{ "channel":1, "state":true }`
- set_beacon `{ "state":true }`
- led_message `{ "text":"Hello", "durationSec":10 }`
- play_voice_preset `{ "presetId":2 }`
- ptz_control `{ "action":"up" }`
- request_snapshot `{}`
- reboot `{}`
- apply_config `{ "config":{...} }`

## Config Retain
Publish to `fleet/<id>/config` with retain=true so agents retrieve desired configuration after reconnect.
