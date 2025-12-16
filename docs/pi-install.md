# Raspberry Pi Install (Step-by-Step)

Use this for Raspberry Pi OS Lite on a Pi 4.

1) Connect Pi to the internet (Ethernet or Wi-Fi).
2) Enable the serial port for the Victron cable:
   - `sudo raspi-config`
   - Interface Options ? Serial Port
   - Disable the login shell, enable the hardware serial port
   - Finish and reboot when asked
3) Install basic tools:
```
sudo apt-get update
sudo apt-get install -y git python3 python3-venv python3-pip mpg123 aplay
```
4) Get the code:
```
git clone <repo-url> tower
cd tower
```
(replace `<repo-url>` with your Git repo URL)
5) Install the controller agent and service:
```
sudo bash controller-agent/install_pi.sh
```
This copies files to `/opt/controller`, creates `/etc/controller/config.json`, installs Python deps, and enables `controller-agent.service`.
6) Set your device settings:
```
sudo nano /etc/controller/config.json
```
- `rtsp.streamUrl`: your camera RTSP URL
- If PTZ: `rtsp.ptz.host`, `user`, `password`
- Broker: change `broker` if not `mqtt://172.245.63.236:1833`
- GPIO pins: only change if your wiring differs from defaults
Save and exit (Ctrl+O, Enter, Ctrl+X in nano).
7) Restart the service to apply changes:
```
sudo systemctl restart controller-agent
```
8) Check it’s running:
```
systemctl status controller-agent
journalctl -u controller-agent -f
```
You should see heartbeats/telemetry publishing; Ctrl+C to stop viewing logs.
9) Done. The backend/dashboard can now see this Pi if the MQTT broker is reachable.

If any step fails, note the error and share it for help.
