# Hardware troubleshooting

| Serial Monitor / dashboard | Cause and fix |
|---|---|
| Wi-Fi never connects | wrong password, or a 5 GHz network (ESP32 is 2.4 GHz only) |
| `POST ... -> -1` | server unreachable: use the PC's LAN IP, same network, open port 5000; guest Wi-Fi often blocks device-to-device traffic |
| `401` | wrong key or device ID, or the device is disabled |
| `403` | device registered as the wrong type, or `VEHICLE_ID` does not match the assigned vehicle |
| `409` | device not assigned to a bin or vehicle, or vehicle inactive |
| `422` | invalid data: distance outside 2-400 cm, 0,0 position, future or over-24-h-old time, poor GPS accuracy (over 100 m or HDOP over 10) |
| `429` | sending too fast (120 messages/min per device) |
| "No valid ultrasonic reading" | check VCC is 5 V, TRIG/ECHO pins, divider, and that nothing is closer than 2 cm |
| Level wrong | check the bin's empty/full distances in the dashboard |
| Level always high | sensor sees the side wall or lid edge; re-mount |
| No GPS fix | go outdoors, check antenna, wait several minutes; TX -> GPIO 16; module baud 9600 |
| Tracker shows Offline | no fix or no network for over 120 s |
| Random reboots | weak USB cable or supply |

General server problems: [../TROUBLESHOOTING.md](../TROUBLESHOOTING.md).
