# Ready-made GPS trackers

Off-the-shelf trackers (GT06, Teltonika, TK103 and so on) speak their own TCP/UDP protocols and cannot post to this API.
Use [Traccar](https://www.traccar.org) (open source, self-hosted) to decode them, then the bridge in `iot/gateway/`.

```
tracker --TCP/UDP--> Traccar --JSON--> traccar-bridge.js --HTTP + X-Device-Key--> backend
```

1. Check the model at https://www.traccar.org/devices/ for its protocol and port. Buy one that lets you set the server.
2. Install Traccar on a machine the tracker can reach from the internet, and add the device (identifier = IMEI).
3. Point the tracker at that server and port, usually by SMS command (see the tracker's manual).
4. In this dashboard, register a **GPS tracker** device and assign the vehicle.
5. In `iot/gateway/`, copy `devices.example.json` to `devices.json` and map IMEI -> `deviceId` and `apiKey`.
6. Run the bridge on the Traccar machine:
   ```bash
   BRIDGE_TOKEN=<long random string> API_URL=http://localhost:5000 node traccar-bridge.js
   ```
7. In `traccar.xml` (see https://www.traccar.org/forward/):
   ```xml
   <entry key='forward.url'>http://localhost:8090</entry>
   <entry key='forward.type'>json</entry>
   <entry key='forward.header'>Authorization: Bearer <long random string></entry>
   <entry key='forward.retry.enable'>true</entry>
   ```
8. Restart Traccar.

Keep the tracker's reporting interval under the "tracker offline after" setting (120 s), or raise the setting.
The bridge's message conversion is unit-tested; the full chain has not been run with Traccar or a physical tracker.
