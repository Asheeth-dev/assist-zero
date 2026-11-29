# Assist Zero

Voice-first digital exam scribe for blind and low-vision students. The student supplies every word;
Assist Zero only captures, formats, edits and records it. **DICTATE** mode writes speech verbatim with no AI;
**COMMAND** mode lets Claude pick one of six fixed tools (never write answers); every action goes into an
Ed25519-signed SHA-256 audit chain.

> Build status: **Phase 6 of 6 — complete.** All modules built and verified: 99 backend, 30 frontend and 16 Playwright
> end-to-end tests pass. Judge-prep documents: [`audit/`](audit/). Live Wispr Flow and Claude calls were not exercised
> (no credentials in the build sandbox); see `audit/BUILD_AND_TEST_REPORT.md`.

## Run it

Requirements: Python 3.12+ with [uv](https://docs.astral.sh/uv/), Node 20+.

```bash
cp .env.example .env            # optional; everything has a working dev default
cd backend && uv sync && uv run uvicorn app.main:app --port 8000
```

```bash
cd frontend && npm install && npm run dev     # http://localhost:5173 (proxies /api -> :8000)
```

With no `INVIGILATOR_PASSCODE_HASH` set, the backend prints a one-run dev invigilator passcode in its log.

## Test

```bash
cd backend && uv run pytest
```

```bash
cd frontend && npm run typecheck && npm run lint && npm test && npm run build
```

End-to-end (starts a **mock** Wispr server, the backend and Vite automatically; needs Chromium for Playwright):

```bash
cd frontend && npm run e2e
```

## Verify an audit trail independently

```bash
curl -s localhost:8000/api/sessions/<session-id>/audit/export > bundle.json
```

```bash
python verify_audit.py bundle.json --public-key <published-base64-key>
```

Exit code 0 = VERIFIED, 1 = CHAIN INVALID. Only `cryptography` is needed; answers stay encrypted.

## Exam console (`/exam/<session-id>`)

| Key / control | Action |
|---|---|
| Hold `Ctrl+Shift+D` (rebindable) | **DICTATE**: speech goes straight into the answer through the deterministic grammar. No AI. |
| Hold `Ctrl+Shift+K` (rebindable) | **COMMAND**: navigate, edit, scratchpad, read back. Requests for help are refused. |
| `Alt+Shift+B` | Toggle Blindfold mode (screen hidden; voice, typing, read-back and alerts continue) |
| Typing in any answer box | Always works; autosaves after 0.8 s; unsaved typing survives a crash or refresh |
| Buttons (Tab-reachable) | Question navigation, read question/answer/chart, mark for review, submit |

## PDFs

After submission the candidate (and the invigilator) can download the **Official Answer Script** and the **Invigilator
Audit Certificate**. They are rendered by headless Chromium (`page.pdf()`) with bundled Noto Sans, Noto Sans
Devanagari, Noto Sans Kannada (SIL OFL) and vendored KaTeX (MIT), then stored encrypted. Install the browser once:

```bash
cd backend && uv run playwright install chromium
```

## Access control

- **Candidate:** the browser that creates an exam session gets an HttpOnly cookie for that session only. Every
  `/api/sessions/<id>/…` route requires it; other sessions and the dashboard API return 401.
- **Invigilator:** sign in at `/invigilator` with the passcode (5 wrong tries → 15-minute lockout). Sessions expire
  after 30 minutes idle or 8 hours. The dashboard is read-only, polls live, never shows the private scratchpad, and
  re-verifies every hash and signature on demand. Invigilator cookies cannot call candidate routes.

## Voice

- **Wispr Flow (primary):** set `WISPR_API_KEY`. The backend mints a short-lived client token; the browser streams
  16 kHz mono int16 PCM in fixed 1-second packets straight to Wispr (`client_ws`). The frozen dictionary is sent as
  `dictionary_context`. Audio never reaches the Assist Zero server.
- **Browser Web Speech (fallback):** used automatically when Wispr is not configured or fails. Chrome/Edge/Safari.
- States shown in the UI: `CONNECTING`, `LIVE`, `FALLBACK`, `OFFLINE`, `ERROR`. Keyboard typing always works.
- Local testing without a Wispr key, against a **mock** server (not the real service):

```bash
cd backend && uv run uvicorn tests.mock_wispr:app --port 8765
```

```bash
cd backend && WISPR_API_KEY=mock WISPR_API_BASE=http://127.0.0.1:8765/api/v1/dash WISPR_WS_URL=ws://127.0.0.1:8765/api/v1/dash/client_ws uv run uvicorn app.main:app --port 8000
```

## Database

No `DATABASE_URL` → SQLite at `backend/assist_zero.db`, tables created automatically on startup.
For Postgres/Supabase set `DATABASE_URL`, then `cd backend && uv run alembic upgrade head`
(if `create_all` already built the tables, run `uv run alembic stamp head` once instead).
A SQLite file left over from Phase 1 lacks the Phase 2 columns: delete `backend/assist_zero.db`, or run
`uv run alembic stamp 549956be4484 && uv run alembic upgrade head`.

## Layout

| Path | What |
|---|---|
| `backend/app/main.py` | FastAPI app, CORS, startup (tables, signing key, passcode) |
| `backend/app/api.py` | Setup, dictionary, MCP and audit endpoints |
| `backend/app/models.py` | `ExamSession`, `Answer`, `AuditEntry` (append-only) |
| `backend/app/ledger.py` | Canonical JSON, SHA-256 chain, Ed25519 signing, verification |
| `backend/app/exam_api.py` | Start, DICTATE, COMMAND, typing, submit, audit verify/export |
| `backend/app/executor.py` | The only code that changes answers: 6 tools, integrity check, ledger writes |
| `backend/app/router.py` | Claude intent router (strict tools) + offline rule parser |
| `backend/app/policy.py` | Deterministic malpractice guard + localised refusal |
| `backend/app/tools.py` | The six tool schemas (Pydantic, strict) |
| `backend/app/grammar_math.py` | Spoken math → AST → LaTeX + spoken read-back (never solves) |
| `backend/app/grammar_code.py` | Spoken Python → code text (never runs/fixes/autocompletes) |
| `backend/app/integrity.py` | Word-level check: committed words must have been spoken |
| `backend/app/crypto.py` | AES-256-GCM field encryption at rest |
| `backend/app/speech.py` | Speech config + server-side Wispr client-token minting |
| `backend/tests/mock_wispr.py` | **Mock** Wispr server for local/E2E tests |
| `frontend/src/voice/` | `SpeechProvider` interface, Wispr + Web Speech providers, `VoiceEngine` state machine, `useVoice` hook, PCM utils |
| `frontend/public/pcm-worklet.js` | AudioWorklet microphone capture (in-memory only) |
| `frontend/src/components/VoiceCheck.tsx` | Pre-exam hold-to-speak microphone check |
| `frontend/src/pages/ExamPage.tsx` | Student console: modes, autosave/recovery, timer + alerts, submit |
| `frontend/src/components/exam/` | Essay/math/code/data workspaces (KaTeX, Python highlighting, SVG chart + table), Blindfold overlay |
| `frontend/src/lib/tts.ts` | Spoken feedback (rate setting; screen-reader mode routes to the live region instead) |
| `backend/app/auth.py` | Cookie sessions, role isolation, expiry, login rate limit |
| `backend/app/invigilator.py` | Dashboard API: sessions, live events (redacted), verify |
| `frontend/src/pages/InvigilatorPage.tsx` | Sign-in, session list, session detail with live feed + Verify Chain Integrity |
| `backend/app/pdf.py` | Answer Script + Audit Certificate rendering (Chromium) |
| `backend/pdf_assets/` | Noto TTFs (OFL) and KaTeX (MIT) used by the PDF renderer |
| `frontend/e2e/`, `frontend/playwright.config.ts` | Playwright E2E + axe accessibility + red-team specs |
| `audit/` | Architecture map, judge prep, demo script, build & test report |
| `verify_audit.py` | Standalone chain verifier for exported bundles |
| `backend/app/dictionary.py` | Single-term rules (no sentences/formulas) |
| `backend/app/wispr_mcp.py` | Read-only Wispr Flow MCP glossary adapter |
| `backend/app/security.py` | scrypt passcode hashing + lockout |
| `backend/data/gate_cs_sample.json` | 4-question sample exam + syllabus terms |
| `backend/migrations/` | Alembic migrations |
| `frontend/src/pages/` | `SetupPage` (step 1), `DictionaryPage` (step 2 + Audit Entry #1) |
