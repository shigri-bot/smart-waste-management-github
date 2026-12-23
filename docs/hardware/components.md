# Parts and approximate costs

Prices are rough estimates from a few Pakistani online listings (mid 2025 to 2026) or general market knowledge.
They change often: confirm with the shop. Local sources include College Road (Rawalpindi), Hall Road (Lahore),
and online shops such as w11stop.com, digilog.pk, collegeroadelectronics.com or Daraz.

## One smart bin
| Part | Approx. PKR | Alternative |
|---|---|---|
| ESP32 DevKit (ESP32-WROOM-32) | 750 - 1,500 | NodeMCU-32S |
| HC-SR04 ultrasonic sensor | 170 - 300 | JSN-SR04T (waterproof, better outdoors; minimum range about 20 cm, so set "full" distance accordingly) |
| Resistors 1 kOhm and 2 kOhm | under 50 | two 1 kOhm in series for the 2 kOhm |
| Jumper wires, breadboard | 200 - 400 | soldered perfboard for permanent use |
| 5 V supply (USB charger or power bank) | 500 - 2,500 | 18650 cell + 5 V boost module |
| Weatherproof box | 300 - 1,000 | food container with a sealed cable gland |
| DHT22 (optional temperature) | 400 - 900 | leave out |

## One vehicle tracker
| Part | Approx. PKR | Alternative |
|---|---|---|
| ESP32 DevKit | 750 - 1,500 | NodeMCU-32S |
| NEO-6M GPS module with antenna | 1,000 - 1,700 | NEO-M8N (better reception) |
| 4G pocket router, or a driver's phone hotspot, plus SIM data | 3,000+ | ready-made GPS tracker, see [gps-trackers.md](gps-trackers.md) |
| 12/24 V to 5 V USB car adapter | 300 - 1,000 | buck converter (set to 5.0 V **before** connecting the ESP32) |

The sketch does not drive SIM800/SIM7600 modules. For cellular, use a pocket router or hotspot, or a ready-made tracker.
SIM800 is 2G only; check coverage before buying any 2G tracker.
