# Free services

No paid service is enabled by default. Limits change: check the official page before relying on one.

| Service | Website | Account / key | Limits and restrictions | Setup | If unavailable |
|---|---|---|---|---|---|
| OpenStreetMap tiles + Leaflet | https://leafletjs.com , https://www.openstreetmap.org | none | Shared volunteer tile servers: light use only, keep attribution. Policy: https://operations.osmfoundation.org/policies/tiles/ | built in | map background is blank; data still listed |
| Nominatim (address lookup) | https://nominatim.org | none | See below | `GEOCODING_CONTACT_EMAIL` | type coordinates by hand |
| OSRM (road distance) | https://project-osrm.org | none | Public server is a demo: non-commercial, no uptime guarantee, no heavy use (app sends at most 1 request/s and caches). Policy: https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy | `OSRM_URL` (empty = off) | straight-line estimate, labelled as such |
| Open-Meteo (weather) | https://open-meteo.com | none | Non-commercial only; under 10,000 calls/day, 5,000/hour, 600/min; CC BY 4.0 attribution. Terms: https://open-meteo.com/en/terms | `WEATHER_ENABLED=true` | weather reported unavailable |
| Socket.IO | https://socket.io | none | library, self-hosted | built in | page data loads on refresh |
| MongoDB Community | https://www.mongodb.com/try/download/community | none for local | runs on your machine | `MONGODB_URI` | API returns errors |
| Mosquitto MQTT (optional, bins only) | https://mosquitto.org | none when self-hosted | enable passwords; do not use public test brokers | `MQTT_URL` | use HTTP (the default) |
| Nodemailer | https://nodemailer.com | needs an SMTP account | library is free; the mail provider sets limits | `SMTP_*` | alert logged as skipped or failed |
| NEO-6M GPS | https://www.u-blox.com | hardware, no fees | needs sky view | [wiring.md](wiring.md) | "no fix", last position kept |

## Nominatim usage policy (read before enabling)
**Policy: https://operations.osmfoundation.org/policies/nominatim/**
- At most **1 request per second for the whole application**, not per user.
- Identify your application (the contact e-mail is sent in the User-Agent); keep OpenStreetMap attribution.
- Cache results. **No autocomplete** and **no bulk or periodic geocoding**.
- The public service can block you; self-host Nominatim for heavier use.

This app only looks up an address when a person presses a button. Do not change that to run automatically.

## E-mail providers
- **Gmail:** turn on 2-step verification, create an App Password. `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`.
  Daily sending is capped (roughly 500 for personal accounts).
- **Brevo:** free account plus SMTP key, about 300 e-mails/day. `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`.

SMS uses Twilio, which is **paid**. Leave `TWILIO_*` empty unless you decide to pay; SMS is then logged as skipped.
A "sent" e-mail means the SMTP server accepted it, not that it reached the inbox.
