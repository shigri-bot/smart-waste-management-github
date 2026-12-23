# Wiring

Disconnect power while wiring. ESP32 GPIO pins are **3.3 V only**.

## Bin sensor: ESP32 + HC-SR04

The HC-SR04 ECHO output is 5 V. It **must** go through a voltage divider.

```
 HC-SR04                                   ESP32 DevKit
 VCC  ------------------------------------ VIN / 5V
 TRIG ------------------------------------ GPIO 5
 ECHO ----[ 1 kOhm ]----+----------------- GPIO 18
                        |
                     [ 2 kOhm ]
                        |
 GND  ------------------+----------------- GND
```

GPIO 18 sees 5 V x 2 / (1 + 2) = 3.3 V.

| HC-SR04 | ESP32 | Note |
|---|---|---|
| VCC | VIN (5V) | available when powered over USB |
| TRIG | GPIO 5 | direct |
| ECHO | GPIO 18 | through 1k/2k divider |
| GND | GND | common ground |

Optional: DHT22 DATA to GPIO 4 (VCC 3V3, 10 kOhm pull-up to 3V3 if the module has none).
Optional battery monitor: battery(+) -> R1 -> GPIO 34 -> R2 -> GND, with `BATTERY_DIVIDER_RATIO = (R1+R2)/R2`
(two 100 kOhm resistors give 2.0, safe for one Li-ion cell).

**Mounting:** in the lid, facing straight down, clear of the side walls. Measure the distance to the bottom of the
empty bin and enter it as `BIN_EMPTY_CM` and as the bin's "empty distance" in the dashboard. The server's value is
the one used for the level.

## Vehicle tracker: ESP32 + NEO-6M

```
 NEO-6M                ESP32 DevKit
 VCC ----------------- 3V3   (5V only if your breakout board has its own regulator)
 GND ----------------- GND
 TX  ----------------- GPIO 16 (ESP32 receives)
 RX  ----------------- GPIO 17 (ESP32 sends)
```

| NEO-6M | ESP32 |
|---|---|
| VCC | 3V3 or 5V (check your board) |
| GND | GND |
| TX | GPIO 16 |
| RX | GPIO 17 |

Use a WROOM board: on WROVER boards GPIO 16/17 are taken by PSRAM.
Put the antenna where it sees the sky (dashboard under the windscreen). The first fix outdoors can take several minutes.
In a vehicle, use a fused supply and a proper car adapter; never connect vehicle 12/24 V to the ESP32.
