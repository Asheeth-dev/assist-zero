# Assist Zero — File Map (Phase 3)

Audit date: 2026-11-28. Every row below was opened and read during the audit. Line counts from `wc -l`.
"Understand?" — **Must** = you must be able to explain it to judges · **Should** = know what it does if probed · **Skip** = boilerplate / safe to ignore.

> Correction to the brief: this is **not** a Lovable / Supabase project. There is no Supabase client, no `src/integrations/supabase`, no RLS. It is a **Python FastAPI backend** + **React/Vite frontend** + **SQLite** (Postgres optional via `DATABASE_URL`) + **Anthropic Claude** for one narrow job.

## Backend — `backend/app/` (Python, FastAPI)

| File | Purpose | Important functions / components | Dependencies | Understand? |
|---|---|---|---|---|
| `main.py` (39) | App entry. Creates tables, loads keys, prints dev passcode, mounts 4 routers, CORS | `lifespan()` (startup), `app` | fastapi, all routers | **Must** |
| `config.py` (54) | All settings from env / `.env` with dev defaults | `Settings`, `effective_database_url` | pydantic-settings | **Must** |
| `db.py` (27) | SQLAlchemy engine + session factory; SQLite fallback | `engine`, `get_db()` | sqlalchemy | Should |
| `models.py` (95) | The 5 database tables | `ExamSession`, `Answer`, `AuditEntry`, `AuthSession`, `Document` | sqlalchemy, `crypto.EncryptedText` | **Must** |
| `schemas.py` (107) | Input validation for setup/settings/dictionary | `SessionCreate`, `AccessibilitySettings`, `Shortcuts` (reserved combos), `FreezeRequest` | pydantic | Should |
| `api.py` (160) | Setup routes: health, exams, create session, settings, dictionary, freeze, MCP import, audit list | `create_session()` :58, `freeze_dictionary()` :122 | ledger, auth, security, wispr_mcp | **Must** |
| `exam_api.py` (159) | Exam routes: start, dictate, command, button action, typing, submit, verify, export, PDFs | `run()` :37 (lock + commit + error mapping), `state()`, `submit()`, `verify()` | executor, ledger, pdf, router | **Must** |
| `executor.py` (396) | **The only code that changes answers.** DICTATE path, COMMAND path, 6 tools, keyboard save, submit | `dictate()` :144, `command()` :181, `_anchor()` :210, `execute()` :234, `_edit()`, `_scratchpad()`, `submit()` :128, `keyboard_save()` :368 | ledger, policy, router, grammars, integrity | **Must** |
| `router.py` (170) | Claude call (COMMAND only) + offline regex command parser fallback | `SYSTEM` prompt :20, `claude()` :115, `offline()` :61, `validated()` :165, `STATUS` | anthropic SDK, tools | **Must** |
| `tools.py` (73) | The 6 tool schemas given to Claude (strict) | `NavigateExam`, `AppendAnswer`, `EditAnswer`, `ScratchpadOp`, `ReadBack`, `FlagMalpracticeAttempt`, `claude_tools()` | pydantic | **Must** |
| `policy.py` (49) | Regex "malpractice" guard, runs before Claude | `RULES`, `check()`, `refusal()` | re | **Must** |
| `integrity.py` (69) | "Every new word must have been spoken" check; verbatim matcher | `check()` :49, `find_verbatim()` :59, `essay_text()` (spoken punctuation) | grammar_code.NUMBERS | **Must** |
| `ledger.py` (135) | Tamper-evident audit chain: SHA-256 hash chain + Ed25519 signatures + verify | `append()` :90, `verify()` :107, `entry_hash()`, `signing_key()` | cryptography, crypto | **Must** |
| `crypto.py` (53) | AES-256-GCM encryption of answers/scratchpad/audit payloads at rest | `encrypt()`, `decrypt()`, `EncryptedText` column type | cryptography | Should |
| `auth.py` (81) | Cookie sessions: student cookie per exam, invigilator cookie; expiry | `issue()`, `require_student()`, `require_invigilator()` | security | **Must** |
| `security.py` (67) | scrypt passcode hashing, dev passcode, in-memory lockout | `hash_passcode()`, `check_passcode()`, `invigilator_hash()`, `Lockout` | hashlib | Should |
| `invigilator.py` (131) | Read-only dashboard API: login, session list, detail + live feed (redacted), verify, PDFs | `login()`, `redact()` :54, `integrity()`, `session_detail()` | auth, ledger, executor | **Must** |
| `speech.py` (76) | Speech config + mints short-lived Wispr Flow tokens (org key stays on server) | `speech_config()`, `mint_token()` :50 | httpx | Should |
| `grammar_math.py` (519) | Spoken math → AST → LaTeX + spoken read-back (never solves) | `tokenize()`, `Parser`, `compile_math()` :513 | re | Should (concept), Skip (internals) |
| `grammar_code.py` (214) | Spoken Python → code text ("open paren" → `(`), indentation | `append_code()`, `compile_line()`, `spoken_line()` | re | Should (concept), Skip (internals) |
| `dictionary.py` (36) | Rules for approved terms (≤3 words, no punctuation) | `term_error()`, `extract_terms()` | re | Skip |
| `wispr_mcp.py` (105) | Optional pre-exam glossary import from Wispr Flow MCP (needs OAuth token; off by default) | `WisprMCP.glossary_terms()` | httpx | Skip |
| `pdf.py` (214) | Answer Script + Audit Certificate PDFs via headless Chromium | `answer_script_html()`, `certificate_html()`, `render()` :170, `document()` :202 | playwright (python), KaTeX assets | Should |

## Backend — other

| File | Purpose | Understand? |
|---|---|---|
| `backend/data/gate_cs_sample.json` | The only exam: 4 questions (essay, math, code, data chart) + syllabus terms. Exam id `GATE-CS-SAMPLE-2026` | **Must** (know the 4 questions) |
| `backend/data/simulated_profiles.json` | Fake UDID candidate profiles (clearly labelled SIMULATED) | Should |
| `backend/migrations/versions/*.py` (4 files) | Alembic migrations for Postgres; SQLite uses `create_all` | Skip |
| `backend/pyproject.toml`, `uv.lock` | Python deps (anthropic 2.14, fastapi, sqlalchemy, cryptography, playwright, httpx, psycopg) | Should |
| `backend/tests/` (9 files, 99 tests) | pytest suite incl. fake Claude client (`test_policy_router.py:68`) and mock Wispr server (`mock_wispr.py`) | Should |
| `backend/pdf_assets/` | Noto fonts + vendored KaTeX for PDFs | Skip |
| `backend/.keys/*.key`, `backend/assist_zero.db` | **Should not be in the ZIP** (gitignored): dev private signing key, dev AES key, and a DB with 3 sessions | **Must** (see security finding S1) |
| `verify_audit.py` (repo root, 92) | Standalone verifier for exported audit bundles (needs only `cryptography`) | **Must** (great demo moment) |

## Frontend — `frontend/src/` (React 18 + TypeScript + Vite + Tailwind v4)

| File | Purpose | Important functions / components | Dependencies | Understand? |
|---|---|---|---|---|
| `main.tsx`, `App.tsx` (60) | Entry + routes: `/`, `/setup/:sid/dictionary`, `/exam/:sid`, `/invigilator`, `/invigilator/:sid` | `App`, lazy-loaded Exam/Invigilator pages | react-router-dom | **Must** |
| `lib/api.ts` (31) | The single fetch wrapper; turns errors into readable messages | `api()`, `ApiError` | fetch | **Must** |
| `pages/SetupPage.tsx` (187) | Step 1: candidate, exam, compensatory time, accessibility, shortcuts → `POST /sessions` | `submit()`, `loadProfile()` | api, a11y | **Must** |
| `pages/DictionaryPage.tsx` (203) | Step 2: approve terms, invigilator passcode → freeze → shows Audit Entry #1, mic check | `Review`, `freeze()`, `Frozen` | api, VoiceCheck | **Must** |
| `pages/ExamPage.tsx` (438) | Exam console: hold-to-talk modes, autosave + local recovery, timer + alerts, submit | `load()`, `save()`, `send()`, `begin()/finish()`, `submit()`, key listeners | api, useVoice, tts, Workspaces | **Must** |
| `pages/InvigilatorPage.tsx` (253) | Login, session list (polls 5 s), session detail + live feed + Verify | `usePoll`, `SessionList`, `SessionView` | api | **Must** |
| `voice/useVoice.ts` (57) | React hook wrapping the voice engine | `press()`, `release()` | engine | Should |
| `voice/engine.ts` (133) | Provider picker + state machine CONNECTING/LIVE/FALLBACK/OFFLINE/ERROR | `VoiceEngine.init()`, `begin()`, `end()` | wispr, webspeech | **Must** |
| `voice/wispr.ts` (124) | Wispr Flow WebSocket streaming (auth → append packets → commit) | `WisprProvider.start/stop` | pcm | Should |
| `voice/webspeech.ts` (79) | Browser SpeechRecognition fallback | `WebSpeechProvider` | — | Should |
| `voice/pcm.ts` (95), `public/pcm-worklet.js` | Mic capture, resample to 16 kHz, 1-s packets | `captureMicrophone`, `Resampler`, `Packetizer` | Web Audio | Skip |
| `voice/types.ts` (45) | Shared voice types + mic error mapping | `SpeechError`, `micError` | — | Skip |
| `components/exam/Workspaces.tsx` (110) | Editors, KaTeX math preview, code view, SVG chart + data table | `Editor`, `MathPreview`, `CodeView`, `DataChart` | katex | Should |
| `components/exam/Blindfold.tsx` (52) | Full-screen "screen hidden" overlay for demos | `Blindfold` | — | Should (demo feature) |
| `components/VoiceCheck.tsx`, `VoiceStatus.tsx` | Pre-exam mic test; status badge | — | useVoice | Skip |
| `components/DownloadPdf.tsx` (34) | Fetch PDF blob and trigger download | `DownloadPdf` | fetch | Skip |
| `components/ui.tsx`, `ShortcutField.tsx` | Buttons, banners, badges; shortcut capture field | — | — | Skip |
| `lib/tts.ts` | Read-back via `speechSynthesis` (or screen-reader live region) | `speak()` | Web Speech | Should |
| `lib/a11y.ts`, `rules.ts`, `shortcuts.ts`, `python.ts`, `types.ts` | Settings → CSS, client-side term rules, key-combo matching, syntax highlighting, TS types | — | — | Skip |
| `*.test.ts(x)` (8 files, 30 tests) | Vitest unit tests | — | vitest, jsdom | Skip |

## Frontend — config & E2E

| File | Purpose | Understand? |
|---|---|---|
| `frontend/package.json` | Scripts: dev, build, lint (oxlint), test (vitest), typecheck, e2e (playwright) | Should |
| `frontend/vite.config.ts` | Dev server :5173, proxies `/api` → `127.0.0.1:8000`; `allowedHosts: ['.loca.lt']` (localtunnel) | **Must** (how front talks to back) |
| `frontend/playwright.config.ts` | Starts mock Wispr :8765 + backend :8100 + Vite :5180 for E2E; hardcodes a Linux Chromium path at :23 | Skip |
| `frontend/e2e/*.spec.ts` (17 tests) | Exam flow, invigilator, voice, red-team (no secrets in bundle), axe accessibility | Should |
| `frontend/tsconfig*.json`, `.oxlintrc.json`, `index.html` | Boilerplate | Skip |

## Root docs

| File | Note |
|---|---|
| `README.md` | Accurate run instructions. **Claim "16 Playwright tests pass" did not hold in this audit** — see AUDIT_REPORT §Critical bugs. |
| `THREAT_MODEL.md` | Good, mostly accurate. Claims lockout is "per session" — true, and that is exactly the bypass in finding S2. |
| `.env.example` | Names only, no real values. Good. |
| `audit/ARCHITECTURE_AND_FILE_MAP.md`, `BUILD_AND_TEST_REPORT.md`, `DEMO_SCRIPT.md`, `JUDGE_PREP_ORIGINAL.md` | Pre-existing AI-generated docs from the build. Not re-verified line by line; treat as marketing until checked. |
