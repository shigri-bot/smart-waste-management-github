# System architecture

```mermaid
flowchart LR
  subgraph Edge["Smart bin (edge)"]
    S[HC-SR04 ultrasonic] --> E[ESP32<br/>median filter + retry]
  end
  E -- "HTTPS POST /api/iot/sensor-data<br/>X-Device-Key" --> API
  E -. "optional MQTT<br/>smartwaste/id/reading" .-> API
  subgraph Server
    API[Express API<br/>JWT + RBAC + zod] --> DB[(MongoDB)]
    API <--> IO[Socket.IO]
    API -- "X-AI-Key" --> AI[Flask AI service<br/>baseline / GBR / OR-Tools]
    API --> N[Twilio SMS · SMTP email]
    JOBS[Jobs: offline · overdue · predictions] --> API
  end
  IO --> ADM[React dashboard<br/>admin · supervisor · viewer]
  IO --> DRV[React driver app<br/>mobile first]
  ADM -- REST --> API
  DRV -- REST --> API
```
