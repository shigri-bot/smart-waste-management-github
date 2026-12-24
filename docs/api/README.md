Interactive API docs: start the backend and open http://localhost:5000/api/docs . Responses: `{success:true,data}` or `{success:false,error,details?}`.

**Postman:** import `smart-waste.postman_collection.json` (generated from `backend/src/routes/index.js`, one request per endpoint, example bodies filled in).
Run *auth → POST /auth/login* first; the access and refresh tokens are saved to collection variables automatically. Set `binId`, `vehicleId`, `employeeId`, `id` as you create records.
For `/iot/sensor-data` put the one-time device key in `deviceKey`.

## Device endpoints (`X-Device-Key` header)
| Endpoint | Body |
|---|---|
| `POST /api/iot/sensor-data` | `deviceId`, `distance` (2-400 cm) or `sensorError: true`; optional `timestamp`, `rssi`, `firmware`, `uptime`, `battery`, `temperature` |
| `POST /api/iot/vehicle-location` | `deviceId`, `latitude`, `longitude` (numbers; omit with `fix: false`); optional `vehicleId`, `speed` (km/h), `accuracy` (m), `satellites`, `hdop`, `heading`, `timestamp` (ISO 8601), `battery`, `rssi`, `firmware`, `uptime` |

Success is `201`. Errors: `401` key, `403` wrong type or vehicle, `409` unassigned, `422` invalid or stale, `429` rate limit (120/min per device).

## Devices, tracking and maps (signed-in users)
| Endpoint | Purpose |
|---|---|
| `GET/POST /sensors`, `GET/PUT /sensors/:id`, `POST /sensors/:id/rotate-key` | device registry, assign, disable, history, new key |
| `GET /tracking/vehicles` | current state of the fleet |
| `GET /tracking/routes/:id` | stops, progress, GPS distance, remaining estimate, path |
| `GET /vehicles/:id/positions?from&to&hours&page&size` | GPS history |
| `GET /vehicles/:id/today` | distance driven since midnight and speed history |
| `GET /geo/search?q=`, `GET /geo/reverse?lat&lng` | Nominatim proxy ([policy](https://operations.osmfoundation.org/policies/nominatim/)) |
| `GET /weather` | Open-Meteo forecast for the depot |

## Socket.IO events
Connect with the access token; events are delivered by permission.
`bin:update` (alias `bin:updated`), `vehicle:update` (alias `vehicle:location`), `vehicle:status`, `device:online`,
`device:offline`, `route:updated`, `alert:new` (alias `alert:created`).
