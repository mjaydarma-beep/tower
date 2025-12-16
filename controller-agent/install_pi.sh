#!/bin/bash
set -euo pipefail
sudo apt-get update
sudo apt-get install -y python3 python3-venv python3-pip mpg123
sudo mkdir -p /opt/controller /etc/controller /opt/controller/presets/voice
sudo cp -r ./controller-agent/* /opt/controller/
sudo cp controller-agent/config.example.json /etc/controller/config.json
python3 -m venv /opt/controller/.venv
source /opt/controller/.venv/bin/activate
pip install -r /opt/controller/requirements.txt
cat >/etc/systemd/system/controller-agent.service <<'UNIT'
[Unit]
Description=Controller Agent
After=network.target

[Service]
ExecStart=/opt/controller/.venv/bin/python /opt/controller/main.py
WorkingDirectory=/opt/controller
Restart=always
User=root

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable controller-agent
sudo systemctl restart controller-agent
