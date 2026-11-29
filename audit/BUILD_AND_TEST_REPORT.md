# Assist Zero — Build & Test Report

Generated at the end of Phase 6 from commands actually executed in the build sandbox (Linux, Python 3.13 via uv,
Node 22, Playwright 1.63 with preinstalled Chromium). Nothing below is claimed without a run.

## Completed features

| Module | Status |
|---|---|
| A. Pre-exam setup, simulated UDID loader, compensatory time, accessibility settings, rebindable shortcuts | Done |
| A. Invigilator-approved dictionary: syllabus list, Wispr MCP read-only adapter (with fallback), freeze → signed Audit Entry #1 | Done (MCP live OAuth not exercised) |
| B. Sample exam: essay, spoken-math → KaTeX + MathML + AST read-back, spoken-code → Python, SVG chart + description + table | Done |
| B. Navigation, autosave, crash/refresh recovery, review flags, server timer, audio time alerts | Done |
| B. DICTATE (Ctrl+Shift+D) vs COMMAND (Ctrl+Shift+K), rebindable, ARIA-announced | Done |
| B. SpeechProvider: Wispr Flow streaming + Web Speech fallback; CONNECTING/LIVE/FALLBACK/OFFLINE/ERROR | Done (live Wispr not exercised) |
| C. Claude intent router, 6 strict tools, offline parser, policy guard, word-level integrity check | Done (live Claude not exercised) |
| D. Blindfold mode; invigilator dashboard with auth, rate limit, expiry, role isolation, redaction, live feed, badges | Done |
| E. Zero audio retention; AES-GCM at rest; SHA-256 chain; Ed25519 per entry; signed final root; `verify_audit.py` | Done |
| E. Answer Script PDF + Audit Certificate PDF via Chromium `page.pdf()` with bundled Noto Devanagari/Kannada | Done |

## Verified vs mocked integrations

| Integration | How it was verified | Live? |
|---|---|---|
| Wispr Flow real-time API | Protocol built from api-docs.wisprflow.ai; real AudioWorklet audio streamed in Chromium to `backend/tests/mock_wispr.py`, which asserted 1-s 32,000-byte packets, sequential positions, commit total, auth first; token minting tested with a mocked HTTP transport | **No — mocked** (no `WISPR_API_KEY`) |
| Wispr Flow MCP (glossary) | Streamable-HTTP JSON-RPC adapter tested against a fake MCP server; UI shows FALLBACK when OAuth absent | **No — mocked** |
| Anthropic Claude router | Request shape, strict schemas, rejection paths and timeout fallback tested with a fake client; live server reports `NOT_CONFIGURED` and uses offline rules | **No — mocked** (no `ANTHROPIC_API_KEY`) |
| Browser Web Speech | Provider tested with a fake `SpeechRecognition`; FALLBACK state verified in Chromium | Partially (headless Chromium cannot recognise speech) |
| Microphone denial | Chromium: injected `NotAllowedError` (headless cannot produce a real denial) and real `NotSupportedError` | Simulated |
| Postgres | Alembic migrations generated and `alembic check` clean on SQLite; Postgres driver installed | **Not run against Postgres** |
| Playwright PDF (Chromium + Noto + KaTeX) | Real PDFs rendered, fonts inspected, pages rasterised and visually checked | Yes |
| Crypto ledger, tamper detection, `verify_audit.py` | Real keys; DB rows edited; API, dashboard and standalone script all report CHAIN INVALID with the entry number | Yes |

## Command results (final gate)

### TypeScript — `npx tsc --noEmit -p tsconfig.app.json`, `-p tsconfig.node.json`, `npx tsc -b --noEmit`
```
tsc app: 0 errors
tsc node: 0 errors
tsc -b: 0 errors
```

### Lint — `npm run lint` (oxlint) → exit 0, 0 errors, 6 warnings
```
src/pages/ExamPage.tsx:92:26: warning react(set-state-in-effect)
src/pages/ExamPage.tsx:221:23: warning react(set-state-in-effect)
src/pages/ExamPage.tsx:240:68: warning react(set-state-in-effect)
src/pages/SetupPage.tsx:30:5: warning react(set-state-in-effect)
src/pages/DictionaryPage.tsx:35:26: warning react(set-state-in-effect)
src/pages/InvigilatorPage.tsx:29:10: warning react(set-state-in-effect)
```
All six are data-loading/timer effects that set state after `await` or on a tick; reviewed and left as is.

### Build — `npm run build` → exit 0, no chunk-size warning (console and dashboard are code-split)
```
dist/assets/index-*.js            209.49 kB │ gzip: 69.09 kB
dist/assets/ExamPage-*.js         284.88 kB │ gzip: 86.01 kB   (KaTeX loads only with the console)
dist/assets/InvigilatorPage-*.js   11.64 kB │ gzip:  4.30 kB
✓ built in 287ms
```
Bundle secret scan (`mock-org-key`, `sk-ant-`, `fl-…`, private keys, scrypt hashes, env var names): **no matches in 67 files**.

### Vitest + RTL — `npm run test` → 8 files, **30 passed**
Covers PCM resampling/packetising/int16 encoding, the Wispr protocol (fake socket), Web Speech provider, voice state
machine (LIVE/FALLBACK/OFFLINE/ERROR transitions), shortcut matching, Python highlighter, KaTeX MathML output, chart table.

### Pytest — `uv run pytest` → **99 passed in 4.62s**
Covers setup validation, dictionary freeze and lockout, math and code grammars (incl. "never evaluates"), policy guard
(EN/HI/KN/Hinglish), offline parser, strict tool schemas, Claude rejection/timeout paths (mocked), all six tools,
integrity check, encryption at rest, tamper detection + standalone verifier agreement, auth isolation/lockout/expiry,
scratchpad redaction, token rate limit, PDFs (fonts, Indic text, escaping, persistence).

### Playwright E2E — `npm run e2e` (webServer array starts mock Wispr :8765, uvicorn :8100, Vite :5180) → **16 passed (1.0m)**
```
✓ a11y: setup page passes axe (WCAG 2.2 AA + AAA contrast) in all three themes
✓ a11y: dictionary, console, Q2–Q4 and invigilator pages pass axe
✓ a11y: phone width (375px): no horizontal page scroll on any screen
✓ exam: DICTATE bypasses AI; COMMAND drives all six tools; malpractice is refused and logged
✓ exam: Q4: SVG chart, verbatim audio description, keyboard-only navigation and table
✓ exam: autosave and mid-exam refresh/crash recovery
✓ exam: Blindfold mode hides the screen while dictation keeps working
✓ exam: submit locks answers and both PDFs download
✓ invigilator: auth, role isolation, live policy event, scratchpad redaction, verify, tamper detection, certificate
✓ redteam: XSS and SQL-like input stay inert text everywhere
✓ redteam: empty, oversized and rapid-fire input are handled without losing answers
✓ redteam: no secrets in any API or dev-served script response
✓ voice: falls back to browser speech when Wispr credentials are absent (config MOCKED as NOT_CONFIGURED)
✓ voice: microphone denial: ERROR with retry, answers preserved, keyboard typing still works (denial SIMULATED)
✓ voice: network loss shows OFFLINE and voice recovers when the connection returns
✓ axe scanner detects an injected AAA contrast failure (guards against a silently disabled check)
```
The crash-recovery test was additionally run 10× in a row: 10/10 passed.

## Defects found and fixed during Phase 6 verification

| Severity | Defect | Fix |
|---|---|---|
| 🟠 High | Crash recovery race: two overlapping state loads could overwrite recovered unsaved typing with the older server copy | Load no longer saves/deletes drafts; recovered drafts go through normal autosave, which deletes a draft only after the server confirms that exact text |
| 🟠 High | Accessibility check gap: axe's AAA contrast rule is disabled by default, so the first a11y run never checked 7:1 | Rule enabled explicitly; sanity test proves an injected 5.3:1 element is caught |
| 🟡 Medium | Missing `<h1>` on invigilator sign-in and exam start screens; empty table header; prohibited `aria-labelledby` on `<kbd>` and unlabeled-role `<div>` | Headings added; sr-only "Actions" header; `aria-describedby` / `role="group"` |
| 🟡 Medium | Chromium embedded variable Noto fonts as unnamed Type 3 glyphs | Static Regular/Bold instances generated with fontTools; Latin, Kannada and Mono now embed as TrueType (see limitation) |
| 🟢 Low | Bundle > 500 kB warning | Route-level code splitting |

Earlier phases' fixes (each found by a live run): microphone faults misreported as Wispr failures (Phase 3), duplicate
live-feed entries when polls overlapped (Phase 5).

## Required external credentials (none are needed to run the app)

| Variable | Purpose | Without it |
|---|---|---|
| `WISPR_API_KEY` | Mint Wispr Flow client tokens | Browser Web Speech fallback |
| `ANTHROPIC_API_KEY` | Claude intent router | Deterministic offline command parser |
| `WISPR_MCP_OAUTH_TOKEN` | Pre-exam glossary import | Pre-loaded syllabus list |
| `INVIGILATOR_PASSCODE_HASH` | Invigilator passcode | Random dev passcode printed at startup |
| `AUDIT_SIGNING_KEY`, `AUDIT_ENCRYPTION_KEY` | Production keys | Dev keys generated under `backend/.keys/` |
| `PDF_CHROMIUM_PATH` | Chromium for PDFs | Playwright's own browser (`uv run playwright install chromium`) |

## Known limitations

- Live Wispr Flow, Wispr MCP and Claude calls were never made (no credentials in the sandbox); behaviour against the real services is unverified.
- Hindi/Kannada support in Wispr Flow is not confirmed by its public docs.
- The Devanagari face is still embedded by Chromium as Type 3 glyphs; rendering and shaping are correct (visually checked) and words extract intact, but some PDF tools will not report it as a named font.
- No testing with real screen readers (NVDA/JAWS/VoiceOver) or by blind users; spoken TTS output was not heard (headless).
- Login lockout, token rate limit and per-session locks are per process; multi-worker deployments need shared state.
- A candidate cannot re-enter from a different browser (no access re-issue flow).
- Postgres path not run; SQLite used for every test.
- Keys come from env/files; no KMS/HSM or rotation.
