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
flowchart LR
    A[Student Voice / Keyboard] --> B{Mode Separation}
    B -->|Dictate Mode| C[Wispr Flow / Web Speech]
    C --> D[Verbatim Answer Script]
    B -->|Command Mode| E[Zero-Assist Intent Router]
    E -->|Claude API / Offline Guard| F{Policy Check}
    F -->|Navigation / Edit| D
    F -->|Malpractice / Answer Request| G[Blocked & Refused]
    D & G --> H[(SHA-256 Audit Ledger)]
    H --> I[Invigilator Dashboard & PDF Export]
