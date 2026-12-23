# Hardware guide

Connect real ESP32 bin sensors and vehicle GPS trackers. Read in this order:

1. [Parts and costs](components.md)
2. [Wiring](wiring.md)
3. [Flashing and first connection](setup.md)
4. [Ready-made GPS trackers (Traccar gateway)](gps-trackers.md)
5. [Free services: limits and policies](free-services.md)
6. [Troubleshooting](troubleshooting.md)

**Status:** the server side was tested with simulated devices and an in-memory database stand-in. The sketches were only
syntax-checked against stand-in headers; they have **not** been compiled with the ESP32 toolchain or run on hardware.
Do your first test on the bench, with the Serial Monitor open.

**Simulated or hardware?** The server decides from the device record (`is_simulated`), never from the payload.
Register real devices as new, non-simulated devices. Never put a real device's key in `iot/esp32/simulator/devices.json`.
