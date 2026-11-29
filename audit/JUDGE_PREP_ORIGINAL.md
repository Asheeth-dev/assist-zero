# Assist Zero — Judge Prep

## Know your product

**30-second pitch.** Thousands of blind and low-vision students in India still depend on human scribes who cancel, misspell
technical terms, can't write equations or indented code, and expose students to suspicion. Assist Zero is a voice-first
exam workstation: hold one key and your exact words become your answer — equations typeset, code indented — with no AI
involved. Hold another key to navigate or edit by voice. AI only routes those commands, can never write an answer, and
every action is recorded in a signed, tamper-evident ledger the invigilator can verify in one click.

**1-minute technical explanation.** Audio is captured in an AudioWorklet and streamed as 16 kHz PCM to Wispr Flow (or the
browser's speech API as fallback); only text reaches our backend. DICTATE transcripts go through deterministic grammars —
spoken math is parsed into an AST and emitted as LaTeX, spoken code into indented Python — then a word-level integrity
check confirms every committed word was spoken. COMMAND transcripts pass a deterministic policy guard, then Claude with
six strict Pydantic tool schemas; the backend rejects free text, unknown tools, extra arguments and any argument that
isn't a verbatim slice of the transcript, and falls back to an offline rule parser. Every action is AES-GCM encrypted,
SHA-256 hash-chained and Ed25519-signed; submission signs the final root, and a 90-line script verifies it with only
the public key.

**3-minute architecture walkthrough.** Use the diagram in `ARCHITECTURE_AND_FILE_MAP.md` and walk it left to right:
(1) setup and the invigilator-frozen dictionary — Audit Entry #1; (2) the voice engine and its five honest states;
(3) the mode split — DICTATE never calls an LLM; (4) the COMMAND pipeline — guard → Claude → schema → verbatim anchor →
executor → integrity check, with the offline parser behind it; (5) the ledger — encrypt, chain, sign, verify;
(6) the invigilator dashboard — separate auth, redacted live feed, Verify button; (7) submission — signed root and two
Chromium-rendered PDFs with Indic fonts.

**Biggest challenge solved.** Making "AI can't help" *provable*, not just promised: Claude is denied the data it would
need (no questions, no answers), restricted to six tools, and its output is mechanically checked for verbatim
provenance — and the proof is a signed log anyone can re-verify.

**Biggest current limitation.** The live Wispr Flow and Claude integrations were built against their published docs and
tested with mocks; they have not been exercised with real credentials. Hindi/Kannada recognition support in Wispr is
also not confirmed by its public docs.

**Realistic next steps.** (1) Live trials with real Wispr/Claude keys and blind students using NVDA/JAWS. (2) KMS-backed
keys with rotation and a published exam-authority public key. (3) Exam-board pilot with real UDID/DigiLocker verification
and an invigilator re-issue flow for device failures.

## Judge Explanation Mode

### Voice Engine
- **Simple:** The student talks; the computer writes down exactly what they said. If the main speech service is down,
  it switches to the browser's built-in one and tells the student.
- **Technical:** `SpeechProvider` interface with two implementations. Wispr: backend mints a short-lived client JWT (org key
  never leaves the server); AudioWorklet → linear resampler → fixed 1-second 16 kHz int16 packets, base64, sequential
  `position`, `commit`; frozen dictionary sent as `dictionary_context`. `VoiceEngine` exposes CONNECTING / LIVE /
  FALLBACK / OFFLINE / ERROR and fails over within the same utterance.
- **One-liner:** Two interchangeable speech providers behind one interface, with an honest five-state status — and audio is never stored.

### Mode Separation (DICTATE vs COMMAND)
- **Simple:** One key means "write what I say", the other means "do what I say". Writing never goes near the AI.
- **Technical:** DICTATE → `/dictate` → `executor.dictate` → grammar → integrity check → ledger with `router: "none"`.
  COMMAND → `/command` → guard → router → executor. Hold-to-talk with rebindable combos that avoid browser and screen-reader keys; mode changes announced via ARIA live regions.
- **One-liner:** The answer path physically has no LLM call in it.

### Claude Zero-Assist Guardrails
- **Simple:** The AI is like a receptionist who only knows six buttons and has never seen the exam paper.
- **Technical:** Claude gets only `{transcript, question number, type, count}`; tools have `strict: true` schemas; one call,
  `disable_parallel_tool_use`; backend re-validates with Pydantic (`extra=forbid`), rejects text replies, and replaces every
  text argument with the exact transcript slice or rejects it (`COMMAND_REJECTED`). The deterministic guard runs first and
  the offline parser runs if Claude is absent, slow or rejected. Word-level integrity check on every answer change.
- **One-liner:** Claude can only point at a tool; deterministic code decides and does everything.

### Cryptographic Audit Ledger
- **Simple:** Every action is sealed in a chain, so changing any old record breaks every seal after it — and the seals can be checked by anyone.
- **Technical:** Payload AES-256-GCM (AAD = session|seq); `entry_hash = SHA-256(canonical JSON of session, seq, type,
  encrypted payload, timestamp, prev_hash)` from a per-session genesis; Ed25519 signature per entry; signed final root at
  submission; unique `(session, seq)` prevents forks. `verify_audit.py` re-implements verification with no app imports.
- **One-liner:** Encrypt, chain, sign — verifiable with only a public key, without decrypting a single answer.

### Invigilator Auth & Dashboard
- **Simple:** The invigilator has their own login and can watch progress live, but can't change answers or read the student's private rough work.
- **Technical:** scrypt passcode, 5-failure lockout, HttpOnly/SameSite=Strict/Secure cookie with hashed token, 30-min idle
  and 8-h expiry, strict role isolation both ways; read-only API with server-side scratchpad redaction; Verify recomputes
  every hash and signature on demand.
- **One-liner:** Separate role, read-only, privacy-preserving, and one click proves integrity.

### PDF Pipeline
- **Simple:** At the end, the student gets an official answer sheet and the invigilator gets a certificate saying how to check it.
- **Technical:** HTML templates (all values escaped) rendered by headless Chromium `page.pdf()` with bundled static Noto
  TTFs (Latin, Devanagari, Kannada, Mono) and vendored KaTeX; the render page is blocked from all network access; PDFs are
  persisted AES-GCM encrypted and served with their SHA-256.
- **One-liner:** Browser-grade Indic shaping and real math typesetting in a signed, verifiable record.

## 20 likely judge questions — honest answers

1. **How do you stop the AI from giving answers?** It never receives the questions or answers, it can only pick one of six
   tools, every text argument must be copied verbatim from what the student said, and a deterministic guard refuses help
   requests before Claude is even called. Dictation never touches the AI at all.
2. **What if someone jailbreaks Claude with a clever spoken prompt?** The worst it can do is choose a different tool. Any
   invented text fails the verbatim check and is logged as `COMMAND_REJECTED`; the integrity check blocks any unspoken word.
3. **Why use Claude at all?** Natural commands ("um, take me to the maths one") are hard to cover with rules. Claude makes
   commands forgiving; the offline parser guarantees the system still works without it.
4. **Why Wispr Flow instead of standard speech-to-text?** Domain context (we send the frozen dictionary), self-correction
   and multilingual support. It's behind an interface, so the browser fallback works if Wispr is unavailable.
5. **Indian accents and regional languages?** English and Hinglish use the English model; Hindi and Kannada are passed as
   language codes. Wispr's public docs don't confirm hi/kn yet, so the UI says so and falls back to the browser recogniser
   (hi-IN / kn-IN). PDFs render Devanagari and Kannada correctly.
6. **Where does the audio go? Privacy?** Directly from the browser to the speech provider; never to our server, never
   stored. The disclosure is shown on screen before the exam. We store only text transcripts, encrypted.
7. **What if the internet drops?** Answers live on the server; typing always works and unsaved typing survives a crash in
   browser storage. Voice shows OFFLINE and resumes automatically. A fully offline speech model is future work.
8. **What if Claude is down or slow?** 8-second timeout, then the offline rule parser handles the command. The policy guard never depends on Claude.
9. **How do you handle maths?** A deterministic spoken-math grammar builds a parse tree, renders LaTeX with KaTeX (plus
   MathML), and reads the same tree back aloud. It never evaluates or simplifies; unparseable speech is kept verbatim and flagged.
10. **And code?** Spoken commands ("new line", "indent", "colon") build Python text. No autocomplete, no auto-indent, never executed. Line-level voice edits.
11. **Can an invigilator tamper with the record?** Any change to any stored entry breaks its hash and the chain; Verify and
    `verify_audit.py` name the entry. Re-signing needs the private key, which never leaves the server.
12. **What stops the server operator from re-signing everything?** Publish the public key out-of-band and sign the final root at
    submission; a re-signed chain would need a different key or a changed root. Production should put the key in an HSM/KMS.
13. **Is a policy trigger an accusation?** No. It's logged neutrally as "requests the scribe declined", and the certificate says so explicitly.
14. **Is it accessible?** Keyboard-only throughout, ARIA live regions, three themes at WCAG AAA 7:1 contrast, verified by
    axe-core in real Chromium on every screen, no horizontal scroll at 375 px, reduced-motion support, screen-reader mode.
    Not yet tested by blind users with NVDA/JAWS.
15. **How does it scale?** Stateless FastAPI + Postgres; per-session locking; chains are per session. Rate limits and
    lockouts are per process today and would move to shared storage for multiple workers.
16. **What's the biggest technical challenge?** Proving zero assistance end-to-end: provenance checks on every AI argument,
    integrity checks on every answer change, and a verifiable signed record.
17. **What's mocked?** In tests, the Wispr server (local mock) and Claude (fake client). The audio pipeline, grammars,
    executor, ledger, auth and PDFs are real. UDID/DigiLocker profiles are simulated and labelled.
18. **What about compensatory time?** Configurable per candidate (default 20 min/hour, prorated) and enforced by the server timer.
19. **What if the student switches devices mid-exam?** Not supported yet: access is bound to the browser that created the session. An invigilator re-issue flow is next.
20. **Why should an exam board trust it?** Every claim is checkable: open verifier, signed root on the answer script,
    per-action log, deterministic code paths, and 99 backend + 30 frontend + 16 browser tests.
