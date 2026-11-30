<div align="center">

# Assist Zero

**Voice-first digital exam scribe for blind and low-vision students.**  
*The student supplies every word; the AI never answers.*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-assist--zero--1.onrender.com-2ea44f?style=for-the-badge)](https://assist-zero-1.onrender.com)
[![API Docs](https://img.shields.io/badge/API%20Docs-Swagger-009688?style=for-the-badge)](https://assist-zero.onrender.com/docs)
[![Python](https://img.shields.io/badge/Python-3.12+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)

</div>

---

## Live Deployment

| Service | URL | Notes |
| :--- | :--- | :--- |
| **Exam Workstation** | https://assist-zero-1.onrender.com | Candidate pre-exam setup & exam interface |
| **Invigilator Dashboard** | https://assist-zero-1.onrender.com/invigilator | Passcode-protected session & audit console |
| **Backend API (Swagger)** | https://assist-zero.onrender.com/docs | Interactive FastAPI documentation |

> **Free-Tier Notice:** Hosted on Render's free tier. If the backend has been idle for 15+ minutes, the first request may take ~50 seconds to wake up.

---

## The Problem

Blind and low-vision students across India rely on human scribes to write high-stakes exams. In practice, human scribes are scarce, often unfamiliar with technical or STEM vocabulary, and introduce transcription errors, fatigue, and anxiety. Meanwhile, standard AI tools cannot be used in exam halls because they can generate or hint at answers.

## The Solution

**Assist Zero** is a deterministic, voice-first exam workstation built specifically for high-stakes academic integrity. It replaces human scribes with a strict **dual-plane architecture** that separates dictation from navigation commands, blocks any attempt to solicit answers, and logs every action in a tamper-evident cryptographic audit trail.

---

## Core Architecture

```mermaid
flowchart TD
    A["<b>Student Voice / Keyboard</b>"]:::input --> B{"<b>Mode Separation</b>"}:::decision

    B -->|"Dictate Mode"| C["<b>Wispr Flow / Web Speech</b>"]:::dictate
    C --> D["<b>Verbatim Answer Script</b>"]:::safe

    B -->|"Command Mode"| E["<b>Zero-Assist Intent Router</b><br/>Claude API / Offline Guard"]:::command
    E --> F{"<b>Policy Check</b>"}:::decision

    F -->|"Navigation / Edit"| D
    F -->|"Malpractice / Answer Request"| G["<b>Blocked & Refused</b>"]:::blocked

    D --> H[("<b>SHA-256 Audit Ledger</b>")]:::audit
    G --> H
    H --> I["<b>Invigilator Dashboard & PDF Export</b>"]:::output

    classDef input fill:#1e293b,stroke:#94a3b8,stroke-width:2px,color:#ffffff
    classDef decision fill:#312e81,stroke:#818cf8,stroke-width:2px,color:#ffffff
    classDef dictate fill:#0f766e,stroke:#2dd4bf,stroke-width:2px,color:#ffffff
    classDef command fill:#1d4ed8,stroke:#60a5fa,stroke-width:2px,color:#ffffff
    classDef safe fill:#15803d,stroke:#4ade80,stroke-width:2px,color:#ffffff
    classDef blocked fill:#b91c1c,stroke:#f87171,stroke-width:2px,color:#ffffff
    classDef audit fill:#4c1d95,stroke:#c084fc,stroke-width:2px,color:#ffffff
    classDef output fill:#0f172a,stroke:#38bdf8,stroke-width:2px,color:#ffffff
```

---

## Key Features

* **Strict Dictate vs. Command Separation**  
  Dictation writes the student's exact words verbatim into the answer box. Command mode handles navigation, reading back, and formatting without ever generating or suggesting exam content.
* **Zero-Assist Policy Guard (with Offline Fallback)**  
  Routes commands through Anthropic Claude with strict tool-only boundaries. If `ANTHROPIC_API_KEY` is unset, it automatically falls back to a built-in deterministic offline rule-based policy guard.
* **Voice-First Capture (with Browser Fallback)**  
  Integrates Wispr Flow speech streaming for accurate technical dictation, with automatic fallback to the browser Web Speech API when `WISPR_API_KEY` is not configured.
* **Pre-Exam Dictionary Freeze**  
  Locks approved domain-specific and technical vocabulary before the exam timer begins so specialized terms transcribe accurately without runtime tampering.
* **Cryptographic Audit Ledger**  
  Every dictation event, command, UI action, and blocked malpractice attempt is sequentially hashed (SHA-256) and verifiable via the Invigilator Dashboard.
* **Multilingual PDF Export**  
  Generates clean, printable answer scripts and audit reports using headless Chromium (Playwright) with Noto Indic font support.
* **Privacy & Compliance by Design**  
  No raw audio retention; designed to run on a standard laptop and headset with encrypted, auditable session logs.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, High-Contrast Accessible UI |
| **Backend** | Python 3.12+, FastAPI, `uv`, Uvicorn |
| **AI & Speech** | Anthropic Claude API, Wispr Flow (with built-in offline & Web Speech fallbacks) |
| **PDF Engine** | Playwright (Headless Chromium) + Noto Indic Fonts |
| **Infrastructure** | Render (Docker Web Service + Static Site with `/api/*` rewrite proxy) |

---

## Project Structure

```text
assist-zero/
├── backend/
│   ├── app/                # FastAPI routes, policy guard, audit ledger, PDF generator
│   ├── Dockerfile          # Production container (Python 3.12 + Playwright Chromium + Noto fonts)
│   └── pyproject.toml      # uv dependency configuration
├── frontend/
│   ├── src/                # React views (Pre-Exam Setup, Exam Workspace, Invigilator Dashboard)
│   └── package.json        # Vite & React scripts
└── .env.example            # Optional API keys & invigilator passcode configuration
```

---

## Local Development

**Prerequisites:** Python 3.12+ with [`uv`](https://docs.astral.sh/uv/), Node.js 20+.

### 1. Clone the Repository
```bash
git clone [https://github.com/Asheeth-dev/assist-zero.git](https://github.com/Asheeth-dev/assist-zero.git)
cd assist-zero
```

### 2. Configure Environment (Optional)
Assist Zero works out of the box with zero API keys using its offline policy guard and browser speech fallback. To enable live Claude/Wispr integrations or a fixed invigilator passcode:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `ANTHROPIC_API_KEY` | No | Enables Claude zero-assist intent routing (falls back to offline guard if unset) |
| `WISPR_API_KEY` | No | Enables Wispr Flow speech streaming (falls back to Web Speech API if unset) |
| `INVIGILATOR_PASSCODE_HASH` | No | Sets a permanent invigilator passcode (prints a one-run dev passcode in logs if unset) |

### 3. Start the Backend
```bash
cd backend
uv sync
uv run uvicorn app.main:app --port 8000
```

### 4. Start the Frontend
```bash
cd frontend
npm install
npm run dev
```
Open **`http://localhost:5173`** in your browser (Vite automatically proxies `/api` requests to port `8000`).

---

## Deployment on Render

Assist Zero is configured for a two-service deployment on Render:

### 1. Backend (Docker Web Service)
* **Root Directory:** `backend`
* **Runtime:** `Docker` (uses `backend/Dockerfile` with Playwright Chromium & Noto Indic fonts)
* **Environment Variables:** Add `ANTHROPIC_API_KEY`, `WISPR_API_KEY`, and `INVIGILATOR_PASSCODE_HASH` as needed.

### 2. Frontend (Static Site)
* **Root Directory:** `frontend`
* **Build Command:** `npm install && npm run build`
* **Publish Directory:** `dist`
* **Redirects/Rewrites** *(must be in this exact order)*:

| Order | Source | Destination | Action |
| :---: | :--- | :--- | :--- |
| **1** | `/api/*` | `https://assist-zero.onrender.com/api/*` | `Rewrite` |
| **2** | `/*` | `/index.html` | `Rewrite` |

---

## Testing the Demo

1. Open **[assist-zero-1.onrender.com](https://assist-zero-1.onrender.com)** and select a simulated candidate profile.
2. Freeze the pre-exam dictionary and start the exam.
3. Dictate or type an answer in **Dictate Mode**, then switch to **Command Mode** and try asking for an answer to verify the zero-assist refusal.
4. Open **`/invigilator`** (grab the dev passcode from your Render backend **Logs** tab) to inspect the SHA-256 audit ledger and export PDFs.
