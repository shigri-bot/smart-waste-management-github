# Data model (MongoDB collections)

```mermaid
erDiagram
  USER ||--o| EMPLOYEE : "profile"
  USER ||--o| ADMIN : "profile"
  USER ||--o{ REFRESHTOKEN : "sessions"
  USER ||--o{ NOTIFICATION : "receives"
  VEHICLE ||--o{ EMPLOYEE : "assigned"
  VEHICLE ||--o{ MAINTENANCELOG : "history"
  BIN ||--o| SENSOR : "device"
  BIN ||--o{ SENSORREADING : "measured"
  BIN ||--o{ AIPREDICTION : "forecast"
  BIN ||--o{ ALERT : "raises"
  ALERT ||--o{ NOTIFICATION : "deliveries"
  ROUTE ||--|{ STOP : "embedded"
  STOP }o--|| BIN : "visits"
  ROUTE }o--o| VEHICLE : "uses"
  ROUTE }o--o| EMPLOYEE : "driven by"
  ROUTE ||--o{ WASTECOLLECTION : "creates"
  BIN ||--o{ WASTECOLLECTION : "emptied"
  EMPLOYEE ||--o{ WASTECOLLECTION : "performs"
  SCHEDULE }o--o| TIMESLOT : "slot"
  SCHEDULE }o--o| EMPLOYEE : "for"
  SCHEDULE }o--o| ROUTE : "plans"
```
