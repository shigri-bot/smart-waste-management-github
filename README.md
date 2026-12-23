# AI-Driven Smart Waste Management System Using IoT

ESP32 + ultrasonic sensors report bin fill levels (HTTP, or optionally MQTT) → Node/Express API + MongoDB → React dashboard with live updates,
a separate Python AI service that predicts when bins fill, route optimisation, SMS/email alerts and a driver workflow.

```
smart-waste-management/
  frontend/     React 18 + Vite + Tailwind + Recharts + Leaflet        (port 5173)
  backend/      Express + Socket.IO + JWT/RBAC + Mongoose                   (port 5000, Swagger at /api/docs)
  ai-service/   Flask + scikit-learn, independently deployable         (port 8000)
  iot/          ESP32 firmware (bin, GPS), Node simulator, Traccar gateway
  database/     MongoDB collection & index documentation
  docs/         architecture, API, test plan
```

Diagrams (Mermaid): `docs/diagrams/` — system architecture, data model, sensor-to-alert sequence, route lifecycle.

## Quick start (local)

Prerequisites: Node 18+, Python 3.10+, MongoDB 5+ (local `mongod`, Atlas, or `docker compose up -d db`). No replica set needed.

```bash
# 1. Backend
cd backend
cp .env.example .env            # set JWT_SECRET (>=32 chars), MONGODB_URI, AI_SERVICE_KEY
npm install
npm run migrate                 # creates collections + indexes (also done on server start)
npm run seed                    # admin, 3 drivers, 3 vehicles, 12 demo bins + 7 days of SIMULATED history
npm run sim:trackers            # optional demo: SIMULATED GPS trackers
npm start

# 2. AI service (new terminal)
cd ai-service
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # AI_SERVICE_KEY must equal the backend's
python run.py

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                     # http://localhost:5173

# 4. Live demo data (new terminal) - SIMULATED sensors, no hardware needed
node iot/esp32/simulator/simulator.js --interval 10 --speed 60
```

Seed logins (printed by `npm run seed`; change the passwords!):
- Administrator: `admin@smartwaste.pk` / `SEED_ADMIN_PASSWORD` (default `ChangeMe!2026`)
- Supervisor: `supervisor@smartwaste.pk` / `Staff!2026`  ·  Viewer: `viewer@smartwaste.pk` / `Staff!2026`
- Driver: `ali.raza@smartwaste.pk` / `Employee!2026`

## Accounts, roles and permissions
**Sign-in / sign-up.** Everyone signs in at `/login`. `/register` ("Request access") creates a *pending* account that cannot sign in
until an administrator approves it in **Users & Access** and picks its role. Admin accounts cannot be self-registered.

| Role | What it is |
|---|---|
| **Administrator** | Always has every permission (incl. users & settings). Cannot be restricted. Only admins can create/edit/disable other admins. |
| **Supervisor** | Operational control (bins, employees, vehicles, routes, schedules, predictions, alerts, reports). Preset has no settings / user management. |
| **Viewer** | Read-only everywhere (all `*.view`). |
| **Driver (employee)** | Driver app only: own routes, tasks, schedule, history, bin issue reports. |

Supervisors and viewers can be customised **per user** with any combination of 19 permissions (`bins.view`, `bins.manage`, `routes.manage`,
`alerts.manage`, `users.manage` …). `*.manage` implies `*.view`. Admins can grant `users.manage` to a trusted supervisor, who can then
approve requests and edit non-admin accounts but never touch administrators.

Enforcement is on the **API** (every route has a permission check; role and permissions are re-read from the database on each request, so
changes and account disabling take effect immediately). The UI additionally hides pages, menu items and buttons a user cannot use.
Safeguards: you cannot demote/disable yourself, the last active administrator cannot be removed, driver ↔ staff role conversion is blocked,
every change is written to `audit_logs`, SMS/email alerts go only to admins and users with `alerts.manage`.

Stuck? Run `npm run doctor` (repo root) for a preflight check and see `docs/TROUBLESHOOTING.md`. Root shortcuts: `npm run setup`, `db:prepare`, `backend`, `ai`, `frontend`, `simulate`, `test`.

## Walk-through
1. **Overview** – cards, charts, live bins, alerts; updates over Socket.IO.
2. **AI Predictions → Run predictions**. With no trained model the labelled *baseline* (linear fill rate) is used.
   Seeded history is flagged simulated, so *Train* only works if you tick “Include simulated readings”; the model is then
   labelled “Trained on simulated data”. Real hardware readings train it without that flag.
3. **Collection Routes → Generate** → pick a route → choose vehicle + driver → *Assign*.
4. Sign in as the driver → *Routes* → *Start route* → mark stops *Collected* / *Couldn’t collect* (or report a damaged bin from the bin page).
5. **Alerts**: crossing warning/full/critical creates one alert per state (no duplicates while open) and notifies in-app, SMS, e-mail
   (channels without credentials are recorded as *skipped*, never as sent).
6. **Reports**: 10 reports, date range, search, CSV / PDF / Print.

## Sessions
Access tokens last 15 min; the app renews them silently with a **rotating refresh token** (7 days, stored hashed, auto-expiring).
Using an already-used refresh token revokes that user's whole session family. Logout, password change/reset, disabling a user or changing
their role revoke sessions server-side. Trade-off: tokens live in `localStorage` (no cookies, so no CSRF); XSS would be the risk, mitigated by
React escaping, helmet and input sanitising.

## Optional: OR-Tools route solver
`pip install -r requirements-ortools.txt` in `ai-service/`, then Settings → Route engine → *OR-Tools*. It solves a capacitated, priority-weighted
vehicle-routing problem (dropped bins cost more the more urgent they are). If it is not installed or errors, routes are generated with the
built-in planner and labelled "OR-Tools fallback". (The solver path itself is untested in this repo's CI environment; its test is skipped unless OR-Tools is installed.)

## Features beyond the original brief
- **One-off tasks:** staff create ad-hoc collections, assign them to a driver, reschedule or cancel them; drivers complete them from *Tasks*.
- **Vehicle maintenance history:** record services/repairs/inspections, optionally putting the vehicle in maintenance (raises an alert).
- **Device management:** add ESP32 devices, rotate keys (old key dies at once), disable devices, from *Settings*.
- **Audit log:** every user/permission/settings change, viewable in *Users & Access → Audit log*.
- **Device telemetry:** firmware reports Wi-Fi signal (dBm), firmware version and uptime; shown in Settings → IoT devices.
- **Auto-retraining:** hourly check retrains the model when enough *new hardware* readings exist (never silently on simulated data); configurable in Settings.
- **Postman collection:** `docs/api/smart-waste.postman_collection.json`.
- **MQTT ingest (optional):** set `MQTT_URL`; devices publish `{"key","distance",...}` to `smartwaste/<deviceId>/reading`.

## Real vs. simulated (by design)
| Item | How it is separated |
|---|---|
| Sensor readings | `sensors.is_simulated` decides, server-side; every reading stores `is_simulated`; UI shows **Simulated / Hardware** tags |
| AI predictions | `method` = `ml_model` or `baseline`; trained models carry MAE/RMSE and a *trained on simulated data* flag; UI says “estimate” |
| Routes | Distance/time are **estimates** (haversine × road factor), never live traffic. Each route records which engine produced it (`ortools-gls`, `cheapest-insertion+2opt`, or a labelled fallback) |
| Vehicle position | `hardware` (registered tracker), `gps` (driver’s phone browser) or `simulated`; all labelled |

## Connecting real hardware
Full instructions: **[docs/hardware/](docs/hardware/README.md)** (parts, wiring, flashing, GPS trackers, free-service limits).

1. Settings -> IoT devices -> *Add device* (leave *simulated* off), assign it to a bin or vehicle, copy the one-time key.
2. Copy `config.example.h` to `config.h` in `iot/esp32/smart_bin/` or `iot/esp32/gps_tracker/` and fill it in.
3. Flash with the Arduino IDE. Wire HC-SR04 ECHO through a 5 V to 3.3 V divider.

The server computes the level: `level = (empty - distance) / (empty - full) * 100`.

## Vehicle tracking
*Vehicle Tracking* shows live positions (Moving / Stopped / Offline / Maintenance), driver, speed, fix status, route
progress and history. Demo without hardware: `cd backend && npm run sim:trackers`, then `npm run simulate`.

## Configuration
Backend `.env`: `MONGODB_URI`, `APP_TIMEZONE` (report/day grouping, default Asia/Karachi), optional `MQTT_*`, `JWT_SECRET`, `AI_SERVICE_URL/KEY`, `TWILIO_*`, `SMTP_*`, `CLIENT_ORIGIN`. Operational values
(thresholds cooldown, offline timeout, depot, speeds) are editable in **Settings**. Nothing secret is hard-coded.
If Twilio/SMTP/AI service/DB are unavailable the API keeps running and reports the failure (skipped/failed deliveries,
“AI service unavailable”, 503s).

## Security notes
bcrypt (cost 12) • JWT bearer auth + role middleware on every route, role-guarded frontend routes • zod validation on all inputs •
schema-validated Mongoose models, zod-validated inputs, `$`-operator keys stripped from request bodies/queries (NoSQL-injection defence), ObjectId-checked ids • helmet, CORS allow-list, rate limits (global, login, per-device) • body HTML neutralised + React escaping •
device keys stored as SHA-256 hashes • generic forgot-password response, 30-min single-use reset token • no public admin registration.
CSRF: the API uses `Authorization` headers, not cookies, so classic CSRF does not apply. Trade-off: the JWT lives in
`localStorage`; for a hardened production deployment move to httpOnly cookies + CSRF tokens and add refresh-token rotation.

## Tests
```bash
cd backend && npm test                                  # unit tests (level maths, thresholds, route planner, validators, permission model)
API_TEST_URL=http://localhost:5000 ADMIN_EMAIL=admin@smartwaste.pk ADMIN_PASSWORD=... npm test   # + live API integration tests
cd backend && npm run smoke                             # runs every controller handler, service and job against a fake DB: catches typos/undefined variables (not query correctness)
cd ai-service && python -m unittest discover -s tests   # auth, honest-untrained status, insufficient data, baseline, train→predict
cd frontend && npm test                                 # vitest: role + permission guards, permission helpers, table sort/paging, simulated/hardware labels, modal a11y
```
Browser end-to-end (Playwright, desktop + phone viewport; needs the full stack running and seeded): `cd e2e && npm install && npm run install-browsers && npm test`.
See `docs/TEST_PLAN.md` for the manual end-to-end checklist.

## Deployment
Docker: put `JWT_SECRET` (32+ chars) and `AI_SERVICE_KEY` in a root `.env`, run `docker compose up --build`, then
`docker compose exec backend node src/migrations/seed.js`. App at http://localhost:8080, API docs at :5000/api/docs.

Manual alternative:
Build the SPA (`npm run build`, serve `dist/` behind nginx with `/api` and `/socket.io` proxied). Run the API with a process
manager (`NODE_ENV=production`), the AI service with `gunicorn -w 2 -b 0.0.0.0:8000 run:app`, MongoDB Atlas or a managed/containerised MongoDB (enable authentication and TLS).
Terminate TLS at the proxy and keep the AI service on a private network.

## Known limitations
- Swagger spec is a compact summary, not a full schema.
- `npm run seed` only seeds an empty database (it skips when the admin already exists). This version stores ids as MongoDB ObjectIds; data from the earlier PostgreSQL version is not migrated.
- No multi-document transactions: multi-step writes are ordered, conditional and compensated instead, so a crash between steps can leave a partial result (e.g. an unassigned collection row). A replica set + transactions would be the next hardening step.
- Route planning orders stops by straight-line distance. OSRM is used only to estimate the remaining distance on the tracking view; no live traffic.
