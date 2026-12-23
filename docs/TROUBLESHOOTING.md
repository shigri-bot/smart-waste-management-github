# First run & troubleshooting

Run `npm run doctor` (from the repo root or `backend/`) first. It checks Node, `.env`, installed packages, MongoDB, the AI service and the API port, and tells you what to fix.

Root shortcuts (each runs in its own terminal): `npm run setup` · `npm run db:prepare` · `npm run backend` · `npm run ai` · `npm run frontend` · `npm run simulate` · `npm test`.

| Symptom | Likely cause / fix |
|---|---|
| Backend exits: "Missing required environment variable" | Copy `backend/.env.example` to `backend/.env`; set `MONGODB_URI` and `JWT_SECRET`. |
| "Cannot connect to MongoDB" | Start MongoDB (`docker compose up -d db`) or fix `MONGODB_URI` (Atlas: allow your IP, use the `mongodb+srv://` URI). |
| Login returns **500** right after the password is accepted | Usually an invalid `JWT_EXPIRES_IN` in `backend/.env` (e.g. a comment left on the same line). Use `JWT_EXPIRES_IN=15m` alone on its line. The server now ignores trailing comments, and in development the 500 response contains a `debug` field (DevTools → Network → login → Response) with the real cause. |
| Login says "Incorrect email or password" for seeded users | The database was not seeded (`npm run seed`) or was seeded earlier with other passwords (see `SEED_*` env vars). |
| Login: "waiting for administrator approval" | The account came from "Request access"; an admin must approve it in Users & Access. |
| Dashboard empty / "No data yet" | Start the simulator (`npm run simulate`) or connect a device; seed data is only 7 days old at seed time. |
| Bins turn Offline after ~15 min | No readings arrived: the simulator is stopped (or the ESP32 lost Wi-Fi). Change the timeout in Settings. |
| AI Predictions: "AI service unavailable" | Start `ai-service` and make sure `AI_SERVICE_KEY` matches in both `.env` files. |
| Train says "Only N usable training examples" | Not enough real history yet; tick "Include simulated readings" for a demo model (it is labelled as such). |
| "OR-Tools unavailable" on routes | Optional. `pip install -r ai-service/requirements-ortools.txt`, or set Route engine back to the built-in heuristic. |
| Map is blank | The browser cannot reach `tile.openstreetmap.org` (offline / blocked). |
| 401 loops after a long idle | Refresh token expired (7 days) or the account was disabled; sign in again. |
| `npm test` integration tests skipped | Set `API_TEST_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` with a running backend. |
| ESP32: HTTP -1 / 401 / 422 | -1 = server unreachable from the device's network; 401 = wrong device key (rotate in Settings → IoT devices); 422 = distance outside 2–400 cm (check wiring). |

Hardware and GPS problems: [hardware/troubleshooting.md](hardware/troubleshooting.md).

If you hit an error that is not listed, the exact message plus the last ~20 log lines is usually enough to diagnose it.
