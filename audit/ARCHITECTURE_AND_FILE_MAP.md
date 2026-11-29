# Assist Zero — Architecture & File Map

## What I need to know (plain language)

Assist Zero replaces a human exam scribe for blind and low-vision candidates. The candidate holds one key to **dictate**
(their words go straight into the answer — no AI touches them) and another key to give **commands** (go to question 3,
replace a phrase, read my answer back). Claude only helps understand *commands*, may only choose one of six fixed
tools, never sees questions or answers, and every tool call is re-checked by deterministic code. Every action is written
to an encrypted, hash-chained, digitally signed log that an invigilator (or anyone with the public key) can verify.

### Tech stack and why

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18 + TypeScript (strict) + Vite + Tailwind 4 | Fast, typed, accessible UI; Tailwind tokens give AAA-contrast themes |
| Math | KaTeX (`htmlAndMathml`) | Real typesetting plus MathML for screen readers; rendered via KaTeX's DOM API, never `dangerouslySetInnerHTML` |
| Voice | Wispr Flow WebSocket (primary) / browser Web Speech (fallback) | Wispr: domain context + self-correction; fallback keeps voice working without credentials |
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 | Strict schemas at every trust boundary; Postgres or zero-config SQLite |
| AI | Anthropic Claude (`claude-opus-5-5`), backend only | Intent routing only, strict tool schemas, low effort, 8 s timeout |
| Crypto | SHA-256 chain, Ed25519 signatures, AES-256-GCM at rest (`cryptography`) | Tamper evidence anyone can verify; confidentiality of answers |
| PDF | Playwright headless Chromium `page.pdf()` + bundled Noto TTFs + vendored KaTeX | Correct Devanagari/Kannada shaping and real math; no native C libraries |
| Tests | Pytest, Vitest + RTL, Playwright (+ axe-core) | Unit → integration → real-browser E2E and accessibility |

### End-to-end data flow

```
Microphone ─▶ AudioWorklet (16 kHz int16, 1 s packets, memory only)
              │
              ├─▶ Wispr Flow (client JWT minted by backend)  ─┐   or   Web Speech API (fallback) ─┐
              │                                               ▼                                   ▼
              │                                     final transcript (text only — audio is never stored)
              ▼
  Hold Ctrl+Shift+D ─▶ POST /dictate ─▶ grammar (essay / spoken-math / spoken-code) ─▶ integrity check ─▶ answer
  Hold Ctrl+Shift+K ─▶ POST /command ─▶ policy guard ─▶ Claude (1 strict tool call) ─▶ schema + verbatim check
                                            │                 └─(unavailable/rejected)─▶ offline rule parser
                                            └─(help request)─▶ refusal + POLICY_TRIGGER
                                    ─▶ deterministic executor (6 tools) ─▶ integrity check ─▶ answer
  Every action ─▶ audit ledger: AES-GCM payload ─▶ SHA-256(prev hash + entry) ─▶ Ed25519 signature ─▶ DB
  Submit ─▶ lock answers ─▶ sign final root hash ─▶ Answer Script PDF + Audit Certificate PDF
  UI/TTS ◀─ spoken feedback (or screen-reader live region)        Invigilator dashboard ◀─ redacted live feed + verify
```

### Database schema

| Table | Key columns | Notes |
|---|---|---|
| `exam_sessions` | id, candidate, exam, language, durations, settings (JSON), status, dictionary + hash, started/ends/submitted, final_root_hash, final_signature | status: setup → frozen → in_progress → submitted |
| `answers` | (session_id, question_id), content*, scratchpad*, marked_for_review | *AES-256-GCM encrypted columns |
| `audit_entries` | (session_id, seq) unique, event_type, payload {"enc": …}, timestamp, prev_hash, entry_hash, signature | append-only; hash covers the encrypted payload |
| `auth_sessions` | token_hash (SHA-256), role, exam_session_id, expires_at, last_seen | cookies hold the raw token; DB never does |
| `documents` | (session_id, kind), sha256, content* | generated PDFs, persisted encrypted |

Migrations: `backend/migrations/versions/` (4 Alembic revisions). Tables auto-create on startup for SQLite.

### Security controls

| Handled | Scoped out for the hackathon |
|---|---|
| Claude isolated: backend-only, 6 strict tools, verbatim-argument check, no access to questions/answers | KMS/HSM key storage and key rotation (keys come from env or 0600 files) |
| Deterministic policy guard (EN/HI/KN/Hinglish) + exact refusal | Professional review of the Hindi/Kannada guard vocabulary |
| Word-level integrity check on every answer change | Multi-worker lockout/rate-limit state (currently per process) |
| SHA-256 chain + Ed25519 per entry + signed final root; standalone verifier | Re-issuing a candidate's access on a new device |
| AES-256-GCM at rest for answers, scratchpad, audit payloads, PDFs | Real UDID/DigiLocker integration (profiles are simulated) |
| HttpOnly + SameSite=Strict + Secure cookies, hashed tokens, role isolation | Formal security audit / penetration test |
| scrypt passcode, 5-try lockout, 30 min idle / 8 h expiry | Live verification against real Wispr Flow and Claude (no credentials in the build sandbox) |
| Scratchpad redaction, neutral policy-event wording | |
| Zero audio retention; secrets never reach the browser (scanned in tests) | |

## File-by-file map

Must = read to explain the system; Should = read for depth; Skip = generated, config or tests you can trust.

| File | Purpose | Key functions / components | Depends on | Level |
|---|---|---|---|---|
| `backend/app/main.py` | App wiring, CORS, startup | `lifespan` (tables, keys, passcode) | all routers | Should |
| `backend/app/config.py` | Settings from env/.env | `Settings` | pydantic-settings | Should |
| `backend/app/db.py` | Engine, SQLite fallback | `get_db`, `backend_name` | SQLAlchemy | Skip |
| `backend/app/models.py` | ORM tables | `ExamSession`, `Answer`, `AuditEntry`, `AuthSession`, `Document` | crypto | Must |
| `backend/app/schemas.py` | Setup/settings validation | `AccessibilitySettings`, `Shortcuts`, `FreezeRequest` | Pydantic | Should |
| `backend/app/api.py` | Setup, dictionary freeze, MCP import | `create_session`, `freeze_dictionary` | ledger, auth | Must |
| `backend/app/dictionary.py` | Single-term rules | `term_error`, `extract_terms` | — | Should |
| `backend/app/wispr_mcp.py` | Read-only Wispr MCP glossary adapter | `WisprMCP.glossary_terms` | httpx | Should |
| `backend/app/exam_api.py` | Exam endpoints, audit verify/export, PDF responses | `run`, `dictate`, `command`, `ui_action`, `verify`, `pdf_response` | executor, ledger, pdf | Must |
| `backend/app/executor.py` | **Only code that changes answers**; 6 tools | `dictate`, `command`, `_anchor`, `_edit`, `_scratchpad`, `submit` | router, policy, grammars, integrity, ledger | Must |
| `backend/app/router.py` | Claude intent router + offline parser | `claude`, `offline`, `validated`, `SYSTEM` | anthropic, tools | Must |
| `backend/app/tools.py` | The six strict tool schemas | `TOOLS`, `claude_tools`, `validate` | Pydantic | Must |
| `backend/app/policy.py` | Deterministic malpractice guard | `check`, `refusal` | — | Must |
| `backend/app/integrity.py` | Word-level integrity, verbatim slices | `check`, `find_verbatim`, `essay_text` | grammar_code | Must |
| `backend/app/grammar_math.py` | Spoken math → AST → LaTeX + read-back | `tokenize`, `Parser`, `compile_math` | — | Must |
| `backend/app/grammar_code.py` | Spoken Python → code text | `append_code`, `compile_line`, `spoken_code` | — | Must |
| `backend/app/ledger.py` | Hash chain, signatures, verification | `append`, `verify`, `entry_hash`, `genesis_hash` | crypto | Must |
| `backend/app/crypto.py` | AES-256-GCM field encryption | `encrypt`, `decrypt`, `EncryptedText` | cryptography | Should |
| `backend/app/security.py` | scrypt passcodes, lockout | `hash_passcode`, `check_passcode`, `Lockout` | stdlib | Should |
| `backend/app/auth.py` | Cookie sessions + role isolation | `issue`, `require_student`, `require_invigilator` | models | Must |
| `backend/app/invigilator.py` | Dashboard API, redaction, verify | `login`, `session_detail`, `redact`, `integrity` | ledger, auth | Must |
| `backend/app/speech.py` | Speech config + Wispr token minting | `speech_config`, `mint_token` | httpx | Should |
| `backend/app/pdf.py` | Answer Script + Audit Certificate PDFs | `answer_script_html`, `certificate_html`, `render`, `document` | Playwright, ledger | Must |
| `backend/pdf_assets/` | Noto TTFs (OFL), vendored KaTeX (MIT) | — | — | Skip |
| `backend/data/gate_cs_sample.json` | 4-question sample exam + syllabus terms | — | — | Should |
| `backend/data/simulated_profiles.json` | Fictional UDID profiles | — | — | Skip |
| `backend/migrations/` | Alembic schema history | 4 revisions | Alembic | Skip |
| `backend/tests/mock_wispr.py` | **Mock** Wispr server for tests/demo rehearsal | token + WebSocket endpoints | FastAPI | Should |
| `backend/tests/test_*.py` | 99 backend tests | — | pytest | Skip |
| `verify_audit.py` | Standalone chain verifier (no app imports) | `verify`, `main` | cryptography | Must |
| `frontend/src/App.tsx` | Routes, header, 3-step explainer | `App`, lazy routes | react-router | Should |
| `frontend/src/pages/SetupPage.tsx` | Candidate, exam, accessibility setup | `SetupPage` | api, ShortcutField | Should |
| `frontend/src/pages/DictionaryPage.tsx` | Dictionary review/freeze, mic check | `Review`, `Frozen` | VoiceCheck | Should |
| `frontend/src/pages/ExamPage.tsx` | Student console: modes, autosave, timer, alerts, submit | `ExamPage`, `begin`, `finish`, `send`, `save`, `load` | useVoice, tts | Must |
| `frontend/src/pages/InvigilatorPage.tsx` | Dashboard: login, list, detail, live feed, verify | `SessionList`, `SessionView`, `EventRow` | api | Must |
| `frontend/src/components/exam/Workspaces.tsx` | Editors, KaTeX, code view, SVG chart + table | `MathRender`, `CodeView`, `DataChart` | katex | Should |
| `frontend/src/components/exam/Blindfold.tsx` | Privacy overlay + waveform | `Blindfold` | Web Audio | Should |
| `frontend/src/components/DownloadPdf.tsx` | PDF download with loading/error states | `DownloadPdf` | fetch | Skip |
| `frontend/src/voice/engine.ts` | Connection state machine, provider choice | `VoiceEngine.init/begin/end` | providers | Must |
| `frontend/src/voice/wispr.ts` | Wispr WebSocket protocol | `WisprProvider` | pcm | Must |
| `frontend/src/voice/webspeech.ts` | Web Speech fallback | `WebSpeechProvider` | browser | Should |
| `frontend/src/voice/pcm.ts` | Resample, 1 s packets, int16 base64, mic capture | `Resampler`, `Packetizer`, `captureMicrophone` | Web Audio | Should |
| `frontend/public/pcm-worklet.js` | AudioWorklet capture | `PcmCapture` | — | Skip |
| `frontend/src/lib/tts.ts`, `shortcuts.ts`, `python.ts`, `rules.ts`, `a11y.ts`, `api.ts` | Speech output, key combos, highlighting, validation mirrors, theming, fetch | — | — | Skip |
| `frontend/e2e/*.spec.ts` + `playwright.config.ts` | 16 real-browser tests, webServer stack | — | Playwright, axe | Should |
