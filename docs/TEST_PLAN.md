# Manual end-to-end checklist
1. Login as admin/driver; wrong password rejected; driver visiting `/admin` is redirected; `curl` driver token on `/api/employees` → 403.
2. Simulator running → Live Monitoring tiles move; Overview shows Simulated tags.
3. POST a reading with a wrong `X-Device-Key` → 401; `distance: 900` → 422; unknown device → 401.
4. Push a bin over its full threshold → one alert appears; repeat readings do not create duplicates; collecting the bin resolves it.
5. Stop the simulator for 15+ min → bins go Offline and `sensor_offline` alerts appear; restart → alerts resolve.
6. AI Predictions: stop the AI service → "AI service unavailable"; start it → baseline predictions; train (include simulated) → model with MAE/RMSE.
7. Generate routes → assign → driver starts → marks stops → route completes, vehicle becomes Available, dashboard counts update.
8. Reports: each type renders; CSV/PDF/print work.
9. Twilio/SMTP unset → deliveries show "skipped".
