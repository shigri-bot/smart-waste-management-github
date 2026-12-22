# Architecture

```
ESP32 (HC-SR04) --HTTPS POST / MQTT--> Express API --Mongoose--> MongoDB
                                   |  \--Socket.IO--> React dashboard / driver app
                                   |--HTTP+key--> Flask AI service (/predict /train /model/status)
                                   |--Twilio SMS / SMTP e-mail
```

* **Ingest**: `deviceAuth` (SHA-256 key) → zod validation → `binService.ingestReading` (recompute level, store reading,
  update bin, update device: ordered writes) → `alertService.evaluateBin` (state tracking + cooldown) → Socket.IO broadcast.
* **Data**: Mongoose models (`backend/src/models`), routes embed their stops, API serialises ObjectIds to string `id`s (`utils/serialize.js`).
* **Alerts**: one open alert per (bin, type); escalation resolves lower open levels; collection / level drop resolves them.
  `notifications` rows record real delivery outcomes per channel.
* **Jobs** (`backend/src/jobs`): offline detection (1 min), overdue collections (10 min), prediction refresh (15 min).
* **AI service**: stateless apart from `trained_models/`. Node sends readings; the service returns predictions which Node stores
  in `ai_predictions`. Multi-horizon gradient boosting on level *deltas*; collection drops excluded from targets; chronological
  80/20 split reports MAE/RMSE and compares against a "no change" benchmark.
* **Routing**: priority = level + critical/full bonus + soon-to-fill bonus; capacity-aware cheapest insertion; 2-opt per vehicle.
* **RBAC**: `authenticate` + `authorize('admin'|'employee')`; employees only see their own routes/collections (enforced in every query).
