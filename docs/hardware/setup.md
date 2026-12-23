# Flashing and first connection

## 1. Start the system
Follow the root [README](../../README.md). If you already have a database from the old version, keep it: new fields are
optional. Run `npm run migrate` in `backend/` to create the new indexes.

The ESP32 cannot use `localhost`. Find your PC's LAN IP (`ipconfig` on Windows, `ip addr` on Linux) and allow TCP port
5000 through the firewall. From a phone on the same Wi-Fi, `http://<PC-IP>:5000/api/health` must answer.

## 2. Register the device (before flashing)
Sign in as admin, then **Settings -> IoT devices -> Add device**.

| | Bin sensor | GPS tracker |
|---|---|---|
| Type | Bin sensor | GPS tracker |
| Device ID | e.g. `BIN-101` | e.g. `GPS-VEHICLE-001` |
| Assign to | a bin | a vehicle |
| Simulated | **off** | **off** |

Copy the key: it is shown **once** (the server stores only a hash). Lost it? Press **New key**; the old one stops at once.

A bin or vehicle holds one device. The demo data already assigns simulated devices: open that device's **Details** and
set it to *Unassigned* first, or add a new bin/vehicle. To keep a vehicle free for real hardware when seeding trackers:
`cd backend && npm run sim:trackers -- --only REG1,REG2` (lists the vehicles that should get simulated ones).
`npm run db:prepare` adds simulated trackers to every vehicle without one.

## 3. Test with curl before touching hardware
```bash
curl -i http://<PC-IP>:5000/api/iot/sensor-data -H "Content-Type: application/json" \
  -H "X-Device-Key: <KEY>" -d '{"deviceId":"BIN-101","distance":30}'

curl -i http://<PC-IP>:5000/api/iot/vehicle-location -H "Content-Type: application/json" \
  -H "X-Device-Key: <KEY>" -d '{"deviceId":"GPS-VEHICLE-001","latitude":33.6844,"longitude":73.0479,"speed":0}'
```
Expect `201`. In Windows PowerShell use `curl.exe` and put the JSON in a file (`-d "@body.json"`).
These test messages count as hardware data for that device, so delete or ignore them in history.

## 4. Arduino IDE
1. Install Arduino IDE 2 from https://www.arduino.cc/en/software
2. File -> Preferences -> Additional boards manager URLs:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. Boards Manager: install **esp32 by Espressif Systems**. Select **ESP32 Dev Module**.
4. Library Manager: **ArduinoJson** (version 7, by Benoit Blanchon); for trackers **TinyGPSPlus** (Mikal Hart);
   for DHT22 **DHT sensor library** (Adafruit).
5. If no serial port appears, install the CP210x or CH340 USB driver for your board and use a data-capable cable.

## 5. Configure and upload
| Device | Folder |
|---|---|
| Bin sensor | `iot/esp32/smart_bin/` |
| Vehicle tracker | `iot/esp32/gps_tracker/` |

Copy `config.example.h` to `config.h` in the same folder and fill in Wi-Fi (2.4 GHz only), `API_URL`, `DEVICE_ID`,
`DEVICE_KEY` (and bin distances). `config.h` is git-ignored: never share it. Open the `.ino`, press **Upload**
(hold BOOT if it stays at "Connecting..."), then open Serial Monitor at **115200**.

The bin sketch sends every 5 minutes, first reading right after boot. Press EN/RESET to send again while testing.

## 6. Confirm on the dashboard
- Settings -> IoT devices: **Online**, source **Hardware**, firmware and signal shown.
- Bin: level changes as you move your hand under the sensor (after the next send).
- Vehicle Tracking: the truck appears once the GPS has a fix (take it outdoors).

## 7. Vehicles on the road
A LAN address only works near your router. The API must be reachable over **HTTPS** on the internet, for example a VPS
behind a reverse proxy. For a short test only, `cloudflared tunnel --url http://localhost:5000` gives a temporary public
URL. That exposes your whole API, so first change every seeded password and set a strong `JWT_SECRET`.
Set `API_URL` to the `https://` address and define `ROOT_CA` in `config.h`; without it the connection is not verified.

## 8. E-mail alerts
Set `SMTP_*` and `ALERT_EMAIL_TO` in `backend/.env` (the seeded `admin@smartwaste.pk` is not a real mailbox).
See [free-services.md](free-services.md). Restart the backend, then fill a test bin past the warning level.
