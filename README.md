# DrishtiFog — AI Highway Fog Safety & Visibility Platform

Real-time winter highway fog monitoring, optical dehazing, stopping-distance physics, and emergency dispatch platform built for North India's Yamuna & Agra–Lucknow Expressways (IST / Asia/Kolkata).

- **Live Web App (AWS ECS Express Mode):** https://dr-d30821e59d7c41c6a645d907232cdea2.ecs.ap-south-1.on.aws
- **Demo Video (YouTube):** https://youtu.be/I_RFkANJKtE

---

## Core Capabilities

- **Optical Dehazing Vision Lab:** OpenCV Dark Channel Prior (DCP) + Guided Filter dehazing with CLAHE contrast restoration, interactive Split-Wipe viewer, and fog density heatmaps.
- **Dual-Pass SAHI Hazard Detection (Amazon Rekognition):** Combines full-frame vehicle detection with far-horizon zoom tiling to recover hidden vehicles deep inside dense whiteouts.
- **Stopping-Distance Physics Engine:** Computes real-time wet/dew/dry asphalt Stopping Sight Distance (SSD) and enforces safe speed caps per visibility reading.
- **Trip Planner & Departure Simulator:** Evaluates 24-hour departure windows, vehicle classes (Hatchback, SUV, Heavy Truck), travel dates, and overnight rollovers across 8 expressway checkpoints.
- **Real-Time Video Lab:** Low-latency continuous OpenCV dehazing for uploaded MP4/WebM clips, live webcam, or synthetic foggy dashcam streams with 1-click cloud escalation.
- **Incidents Audit Ledger:** Immutable DynamoDB + S3 evidence archive with presigned imagery, archived Polly voice dispatches, JSON export, and printable official safety reports.
- **DrishtiAI Co-Pilot:** Floating context-aware assistant grounded in live DynamoDB telemetry, stopping physics, voice I/O, and 1-click UI actions (Amazon Bedrock-ready with deterministic fallback).
- **Branded Corridor Alerting:** Publishes live cloud alert events to Amazon SNS alongside mobile-optimized, severity-themed HTML safety bulletins with S3-persisted subscribers.

---

## AWS Architecture (`ap-south-1`)

```text
[GitHub Actions CI/CD] --> [Amazon ECR] --> [AWS ECS Express Mode: FastAPI + React + OpenCV DCP]
                                                    /    |     |     |     |     \
                                                   v     v     v     v     v      v
                                                  S3    DDB  Rekog Polly  SNS   Bedrock
```

| AWS Service | Role in DrishtiFog |
| :--- | :--- |
| **Amazon ECS (Express Mode)** | Hosts the unified Docker container (FastAPI backend + compiled React SPA) over HTTPS |
| **Amazon ECR** | Stores container images built automatically via GitHub Actions on push to `main` |
| **Amazon S3** | Stores foggy captures, dehazed outputs, fog heatmaps, Polly MP3 audio (presigned URLs), and persisted alert subscribers |
| **Amazon DynamoDB** | Persists live state for 8 expressway corridor nodes and the immutable incident audit ledger |
| **Amazon Rekognition** | Dual-pass foreground + SAHI far-horizon vehicle & hazard bounding boxes |
| **Amazon Polly** | Neural Indian English (Kajal) voice safety briefings |
| **Amazon SNS** | Instant highway fog alert event broadcasts (`DrishtiFogAlerts`) with IST timestamps |
| **Amazon Bedrock** | Drop-in Converse integration (`BEDROCK_MODEL_ID`) with automatic telemetry fallback |

---

## Quick Start (Local Development)

### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate | Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Fill in your AWS keys & resource names
uvicorn main:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

### 3. Production Single-Server Run (Docker)
```bash
docker build -t drishtifog .
docker run -p 8000:8000 --env-file backend/.env drishtifog
```
Open `http://localhost:8000` — FastAPI serves both the compiled React frontend and all `/api/*` endpoints from a single container.
