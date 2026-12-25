# Assist Zero — Judge Prep (Phase 11)

Grounded in the code as audited on 2026-11-28 (see `AUDIT_REPORT.md` for evidence and file/line references).
The previous AI-generated version of this file is in git history: `git show 8913249:audit/JUDGE_PREP_ORIGINAL.md`.

> Ground truth to keep straight: **FastAPI + SQLite backend, React/Vite frontend, Claude Opus 5.5 for COMMAND routing only. Not Supabase, not Lovable Cloud.** Live Claude and Wispr calls have not been tested with real keys yet. Say so if asked, and don't claim otherwise.

---

## 0. Pitches

**10 seconds:** "Blind students speak their exam answers; Assist Zero writes down exactly what they said, nothing more, and proves it with a signed log."

**30 seconds:** "Blind and low-vision students rely on human scribes who mishear technical terms, can't write equations or indented code, and invite suspicion. Assist Zero is a voice exam console. Hold one key and your exact words become your answer: math becomes typeset LaTeX, spoken code becomes Python, and no AI touches it. Hold another key to navigate or edit by voice. There, AI may only choose one of six fixed actions and can never add words. Every action goes into a signed, tamper-evident log the invigilator can verify with one click."

---

## 1. The DICTATE / COMMAND split (core idea)

- **Simple:** "There are two buttons. One is a plain pen: whatever you say gets written, with no AI involved. The other is a remote control: 'next question', 'read my answer', 'replace this word'. The remote can't write anything you didn't say."
- **Technical:** "DICTATE calls `executor.dictate()`, which runs only deterministic grammars (spoken punctuation, a math parser that emits LaTeX, a spoken-Python compiler) and an integrity check that every added word was spoken. COMMAND runs a regex policy guard, then Claude with six strict tool schemas, then backend validation. Both paths write an audit entry in the same transaction as the answer change."
- **One-liner:** "Dictation never touches AI; commands use AI only to pick a button."

## 2. AI logic (Claude as intent router)

- **Simple:** "The AI is a receptionist, not a tutor. It hears 'go to question three' and presses the right button. It never sees the questions or the answers, so it has nothing to help with."
- **Technical:** "`router.claude()` sends only `{transcript, current_question, question_type, question_count}` to `claude-opus-5-5`, with low effort, `tool_choice: auto` with parallel tool use disabled, six Pydantic-generated strict tools, and server-side refusal fallback. We reject anything except exactly one tool call. `_anchor()` replaces every text argument with the exact slice of the transcript it came from, and rejects it if Claude's text isn't a verbatim slice. Then `integrity.check()` verifies the new answer contains no words the candidate didn't say. Any failure (timeout, auth, rate limit, refusal, bad schema) falls back to a deterministic regex parser."
- **One-liner:** "Claude sees only the command, must answer with one of six validated buttons, and every word it passes is checked against what the student actually said."

**Likely follow-ups**
- *"Why use an LLM at all?"* → "To handle natural phrasing of commands. The offline regex parser already covers the common phrasings, so the LLM is optional and the demo works without it."
- *"What if the student asks the AI for the answer?"* → "A deterministic regex guard catches it before Claude is called and gives a fixed refusal in the student's language. It's logged neutrally as a POLICY_TRIGGER event, not as an accusation. Claude also has a `flag_malpractice_attempt` tool for anything the regex misses."
- *"Prompt injection?"* → "The transcript is sent as JSON data, the system prompt says to treat it as data, and even a fully compromised reply can only pick one of six tools whose text must be copied verbatim from what was said."
- *"Known weakness?"* → "The regex guard is conservative. It refuses some innocent commands containing words like 'define' or 'solution'. We chose false refusals over false help, and answer content belongs in DICTATE anyway."
- *"Has it run against the real Claude API?"* → Honest answer: "It's tested with a fake client covering every rejection path. With our key it's (✅ tested live / ❌ not yet). Without a key the system reports NOT_CONFIGURED and uses the rules." *(Fill in after you test.)*

## 3. Tamper-evident audit log

- **Simple:** "Every action is like a page in a notebook where each page is stamped with a fingerprint of the page before it, and signed. Rip out or edit a page and the stamps stop matching. Anyone can check this, and they don't need to read the answers to do it."
- **Technical:** "`ledger.append()` encrypts the payload with AES-256-GCM, with the session and sequence number as additional data. It then computes SHA-256 over canonical JSON of (session, seq, event type, encrypted payload, timestamp, previous hash), chained from a per-session genesis hash, and signs that hash with Ed25519. A UNIQUE(session, seq) constraint prevents forks. At submit, the final root hash is signed. `verify_audit.py` re-checks sequence, links, hashes and signatures using only the public key."
- **One-liner:** "A hash-chained, Ed25519-signed, encrypted event log that a third party can verify without decrypting anything."
- *Follow-up "Who holds the private key?"* → "The server: from env `AUDIT_SIGNING_KEY`, or a generated dev key file. For production you'd use a KMS/HSM and publish the public key out-of-band. That's scoped out for the hackathon." *(And make sure the dev key isn't in anything you hand out; see audit S1.)*

## 4. Database

- **Simple:** "A single database file on the server stores each exam, the answers, and the log. Answers are stored scrambled (encrypted), so even someone reading the file sees gibberish."
- **Technical:** "SQLAlchemy with SQLite by default, and Postgres supported via `DATABASE_URL` plus Alembic migrations. Five tables: `exam_sessions`, `answers` (encrypted content and scratchpad, unique per session+question), `audit_entries` (append-only, encrypted payload, unique per session+seq), `auth_sessions` (only SHA-256 hashes of cookie tokens), and `documents` (encrypted PDFs). Encryption is a transparent AES-GCM column type."
- **One-liner:** "SQLite with field-level AES-GCM encryption and an append-only audit table."
- *Follow-up "Supabase? RLS?"* → "No Supabase. Authorization lives in FastAPI dependencies: every exam route checks a per-session HttpOnly cookie, and invigilator routes check a separate role cookie."

## 5. Authentication & roles

- **Simple:** "The browser that starts an exam gets a key that opens only that exam. The invigilator has a passcode for a separate, read-only dashboard. Neither key opens the other's doors. What the invigilator types on the candidate's screen is a third one that only approves the exam."
- **Technical:** "Student: a 256-bit random token in an HttpOnly, SameSite=Strict, Secure cookie scoped to `/api`, issued on session creation. Only its SHA-256 is stored, and it's checked against the URL's session id. Invigilator: scrypt-hashed passcode, 5 failures per 15 minutes lockout, 30-minute idle and 8-hour absolute expiry, server-side revocation on logout. Roles are isolated in both directions (tested)."
- **One-liner:** "Per-exam HttpOnly cookies for students, a scrypt passcode with lockout and expiry for invigilators, and strict role isolation."
- *Honest limits if probed:* "A candidate can't switch browsers mid-exam yet (there's no re-issue flow). Lockouts are in memory per process. The approval passcode is shared by a sitting, so a candidate who read it could approve a later exam; one-time codes would close that."

## 6. Voice / speech pipeline

- **Simple:** "The microphone only listens while you hold the key. Your voice goes straight to the speech service and only the text comes back to us. We never record or store audio."
- **Technical:** "An AudioWorklet captures the mic, which is resampled to 16 kHz mono int16 and sent in 1-second packets over a WebSocket to Wispr Flow. The browser authenticates with a short-lived JWT minted by our backend, so the org key never leaves the server. If Wispr isn't configured or fails, it falls back to the browser's Web Speech API for the same utterance. A state machine shows CONNECTING/LIVE/FALLBACK/OFFLINE/ERROR, and keyboard typing always works."
- **One-liner:** "Hold-to-talk streaming to Wispr Flow with automatic browser-speech fallback; audio never reaches our server."
- *Be ready to say which provider you're running live (Wispr needs `WISPR_API_KEY`; otherwise Web Speech in Chrome).*

## 7. Math & code formatting (grammars)

- **Simple:** "Say 'T of n equals 2 T of n over 2 plus n' and it appears as a properly typeset formula, then gets read back to you. It formats; it never solves."
- **Technical:** "`grammar_math.py` tokenizes spoken phrases with a longest-match phrase table and runs a precedence parser (relation > plus/minus > times > over > unary > postfix) into an AST, which emits both LaTeX and a spoken read-back. Unknown words stay verbatim as `\mathrm{…}`. `grammar_code.py` maps spoken tokens ('open paren', 'colon') to Python text with explicit indentation. There's no autocomplete, and code is never executed."
- **One-liner:** "Deterministic speech-to-LaTeX and speech-to-Python grammars that format but never compute."

## 8. Invigilator dashboard

- **Simple:** "The invigilator sees each candidate's progress live, sees any flagged requests, and can press one button to prove nothing was altered. They can't see the student's private rough notes."
- **Technical:** "Polling every 5 s. Read-only routes behind the `az_inv` cookie. The event feed is decrypted server-side and redacted (scratchpad text and scratchpad-adding commands). Verify re-runs `ledger.verify` over all entries plus the signed final root and shows VERIFIED / POLICY TRIGGER / CHAIN INVALID."
- **One-liner:** "A live, read-only, privacy-redacted dashboard with one-click cryptographic verification."

## 9. Reliability & fallbacks

- **Simple:** "If the AI is down, rules take over. If the voice service is down, the browser's voice takes over. If voice fails entirely, typing still works, and unsaved typing survives a page refresh."
- **Technical:** "Claude → offline regex parser. Wispr → Web Speech → OFFLINE/ERROR with Retry. Typing autosaves after 0.8 s with a localStorage draft, recovered on reload. The timer is server-authoritative (`ends_at`), and all writes are rejected after submission or 5 seconds after time-out, which lets the last words arrive on a slow network. Each exam action runs under a per-session lock in one DB transaction."
- **One-liner:** "Every external dependency has a deterministic fallback, and the student can always type."
- *Caveat to know:* the refresh-recovery E2E test is flaky (1 failure in 4 runs during the audit). Avoid improvising a refresh demo until it's fixed.

## 10. PDFs

- **Simple:** "After submitting, the student and invigilator can download an official answer script and an audit certificate that shows how to independently verify the exam."
- **Technical:** "Rendered once after submission by headless Chromium via Playwright with bundled Noto Devanagari/Kannada fonts and vendored KaTeX. All values are HTML-escaped and all non-file requests are blocked during rendering. Stored AES-GCM encrypted with a SHA-256 header."
- **One-liner:** "Chromium-rendered, Indic-font-correct answer script and audit certificate, generated once and stored encrypted."

## 11. Tech stack choices (defend in one line each)

| Choice | Defence |
|---|---|
| FastAPI | Pydantic models validate requests *and* generate Claude's tool schemas, one source of truth. |
| SQLite | Zero setup for a single-machine exam room; Postgres is one env var away. |
| Ed25519 + SHA-256 chain | Fast, standard, and verifiable by anyone with a 90-line script. |
| Claude Opus 5.5 at low effort | Strong instruction-following for strict tool use; low effort keeps latency down; it's optional. |
| Wispr Flow + Web Speech | A high-quality primary provider and a free, built-in fallback. |
| Playwright for PDFs | The only practical way we found to shape Devanagari/Kannada correctly and typeset math. |
| React + Vite + Tailwind | Fast to build; accessibility is tested with axe (WCAG 2.2 AA plus AAA contrast). |

## 12. Rapid-fire Q&A

| Question | Answer |
|---|---|
| Does the AI ever write answers? | No. DICTATE has no AI; COMMAND text must be a verbatim slice of what was spoken, then integrity-checked. |
| What does Claude see? | Only the spoken command, the question number and type. No question text, no answers. |
| What if Claude is down? | Deterministic offline rules; the response says `router: offline_rules`. |
| Where is audio stored? | Nowhere. It goes browser → speech provider; we only get text. |
| How do you prove no tampering? | Hash chain + Ed25519 signatures + signed final root; `verify_audit.py` with the public key. |
| Can the invigilator read the scratchpad? | No, it's redacted server-side. |
| Database? | SQLite (Postgres optional), AES-GCM encrypted fields. |
| Languages? | UI refusals in EN/HI/KN; recognition depends on the provider (Hindi/Kannada on Wispr unconfirmed). |
| Is the UDID real? | No, these are clearly labelled simulated profiles. There's no DigiLocker integration. |
| Tests? | 99 backend, 30 frontend unit, 16 Playwright E2E incl. accessibility and red-team (15/16 passed in the audit run; one flaky). |
| Biggest limitation? | Live integrations not yet tested with real keys; the regex guard over-refuses; single-process, single-exam demo. |
| What would you build next? | Re-issue flow for a candidate's session, KMS-held signing keys, server-side auto-submit at time-out, multi-exam support. |
