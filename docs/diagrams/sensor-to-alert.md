# From a sensor reading to a notification

```mermaid
sequenceDiagram
  participant D as ESP32
  participant A as API
  participant DB as MongoDB
  participant W as Dashboards (Socket.IO)
  participant N as Twilio / SMTP
  D->>A: POST distance, X-Device-Key
  A->>A: validate (2-400 cm) + verify SHA-256 key
  A->>A: level = (empty - distance) / (empty - full) x 100
  A->>DB: insert reading, update bin + device
  A-->>W: bin:update (live tile / map / charts)
  alt status is nearly full / full / critical
    A->>DB: one open alert per bin+type (escalate, never duplicate)
    A->>N: SMS + email only if cooldown passed
    A-->>W: alert:new + in-app notification
  else level dropped
    A->>DB: resolve open level alerts
  end
```

# Route lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: Generate (heuristic or OR-Tools)
  draft --> draft: Recalculate
  draft --> assigned: Assign vehicle + driver
  assigned --> in_progress: Driver starts route
  in_progress --> completed: Last stop marked
  draft --> [*]: Delete
  assigned --> [*]: Delete
```
