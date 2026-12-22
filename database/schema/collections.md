# Collections

| Collection | Purpose | Key fields / relations | Indexes |
|---|---|---|---|
| `users` | Every account (admin, supervisor, viewer, employee) | `email`, `role`, `permissions[]`, `approval_status`, `is_active`; `password_hash` is `select:false` | unique `email` |
| `admins` | Admin profile (spec entity) | `user_id → users` | unique `user_id` |
| `employees` | Driver profile | `user_id → users`, `employee_code`, `shift`, `vehicle_id → vehicles` | unique `user_id`, `employee_code` |
| `vehicles` | Collection vehicles | `reg_number`, `status`, `capacity_liters`, last position + `location_source` (gps/simulated) | unique `reg_number` |
| `maintenancelogs` | Vehicle service/repair history | `vehicle_id`, `kind`, `performed_on`, `cost`, `next_due_on` | `vehicle_id, performed_on` |
| `bins` | Smart bins | `bin_code`, lat/lng, calibration (`empty/full_distance_cm`), thresholds, `waste_level`, `status` | unique `bin_code`; `is_active, status` |
| `sensors` | ESP32 devices (IoT) | `device_id`, `bin_id → bins`, `api_key_hash` (SHA-256), `is_simulated` | unique `device_id`; unique partial `bin_id` |
| `sensorreadings` | Time series of readings | `bin_id`, `distance_cm`, `waste_level`, `recorded_at`, `is_simulated` | `bin_id, recorded_at desc` |
| `aipredictions` | Stored predictions | `method` (ml_model/baseline), `horizons[]`, `hours_until_full`, `confidence`, `error_margin` | `bin_id, created_at desc` |
| `routes` | Optimised routes | `vehicle_id`, `employee_id`, `status`, **embedded `stops[]`** `{bin_id, stop_order, leg_distance_km, status}` | `employee_id, status` |
| `schedules` / `timeslots` | Planned collections | `collection_date` (YYYY-MM-DD), `time_slot_id`, `employee_id`, `vehicle_id`, `route_id` | `collection_date` |
| `wastecollections` | Every pickup / task | `bin_id`, `employee_id`, `route_id` + `route_stop_id` (null for one-off tasks), `status`, `scheduled_for`, `rescheduled_to` | `status, created_at`; `employee_id, status`; `route_stop_id` |
| `alerts` / `notifications` | Alert state + delivery log per channel | `type`, `priority`, `status`, `last_notified_at`; notification `channel`, `status` | `status, bin_id, type`; `user_id, channel, read_at` |
| `reports`, `settings`, `auditlogs` | Report history, key/value settings, audit trail | | `settings.key` unique; `auditlogs.created_at` |

Notes: no multi-document transactions are used. Multi-step writes are ordered, idempotent and conditional (e.g. a route stop is
completed with an atomic `findOneAndUpdate` on `{stop pending}`), with compensation where a partial failure would leave orphans.
