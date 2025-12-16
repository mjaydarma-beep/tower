# Controller Agent

Python 3.11 service for Raspberry Pi OS Lite. Publishes telemetry/heartbeats, handles commands, and interfaces with GPIO, PTZ, and VE.Direct (stubbed when hardware not present).

## Run (dev)
```
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python main.py
```

## Systemd unit
Place as `/etc/systemd/system/controller-agent.service`:
```
[Unit]
Description=Controller Agent
After=network.target

[Service]
ExecStart=/usr/bin/python3 /opt/controller/main.py
WorkingDirectory=/opt/controller
Restart=always
User=root

[Install]
WantedBy=multi-user.target
```

## Config
Config is read from `/etc/controller/config.json` (see `config.example.json`).
