# Assist Zero — Threat Model (Phase 6, final)

## Trust boundaries
Browser (untrusted) → FastAPI backend (trusted; holds all keys) → Anthropic API (untrusted output) / database (untrusted storage).

| Threat | Control (status) |
|---|---|
| AI supplies answer content | DICTATE never calls Claude. COMMAND: Claude sees only the command transcript + question number/type (never question text, answers, scratchpad or chart data); picks 1 of 6 strict tools; backend re-validates schema, rejects free text, multiple calls, unknown tools and extra args; every text argument must be a verbatim slice of the transcript or the call is rejected and logged `COMMAND_REJECTED` (**done**) |
| Words added that the student never said | Word-level integrity check on every answer change: added words ⊆ spoken words (digits exempt, since grammars map "two"→2) (**done**) |
| Claude unavailable / slow / refuses | 8 s timeout, 1 retry, then deterministic offline parser; policy guard is deterministic and runs first regardless (**done**) |
| Prompt injection via spoken command | Transcript passed as JSON data; guard runs before Claude; arguments verified verbatim after; Claude has no tool that can generate content (**done**) |
| Requests for answers/hints/formulas/explanations/fixes | Deterministic guard (EN/HI/KN/Hinglish patterns) → exact localised refusal, logged neutrally as `POLICY_TRIGGER` (**done**). Known limit: COMMAND phrases containing words like "solution" are refused even if innocent; content belongs in DICTATE |
| Grammar producing content | Math grammar never evaluates/simplifies; unparseable speech is kept verbatim and flagged, not guessed. Code grammar has no autocomplete and no auto-indent. LaTeX output only contains escaped `\mathrm{letters}` for unknown words (**done**) |
| Audit log tampering | Canonical-JSON SHA-256 chain from per-session genesis; every entry Ed25519-signed; signed final root at submission; `(session_id, seq)` unique blocks forks; `/audit/verify` + standalone `verify_audit.py` detect any edit, deletion, reorder or re-signing with another key (**done**) |
| Data at rest | AES-256-GCM on answers, scratchpad and every audit payload; audit ciphertext bound to (session, seq) via AAD; hashes cover ciphertext so third parties verify without decrypting (**done**) |
| Key management | `AUDIT_SIGNING_KEY` (Ed25519) and `AUDIT_ENCRYPTION_KEY` (AES-256) from env, else dev keys in 0600 files under `backend/.keys/` (gitignored). Production: KMS/HSM, key rotation with key IDs — **scoped out for hackathon**. Publish the public key out-of-band so verifiers don't trust the bundle's copy |
| Passcode brute force | scrypt + constant-time compare + 5 failures / 15 min lockout per client, counted separately for the dashboard and for approvals (**done**, in-memory per process) |
| Candidate reads the passcode typed on their own screen | Approvals use a separate passcode that opens neither the dashboard nor any exam; the dashboard refuses any passcode that also works for approvals (**done**). Known limit: a candidate who has read it could approve a later exam, so change it between sittings; one-time codes would close this |
| Candidate enters a longer exam time during setup | The approval screen shows the total time, and the approval signs it in audit entry #1 (**done**). Known limit: a tampered candidate page could show the approver another time; the dashboard and the certificate show the real one |
| Race / double submission | Per-session lock + unique `(session_id, seq)`; conflicts return 409, never fork the chain (**done**, lock per process) |
| Time manipulation | Server-authoritative `ends_at`; all writes rejected after expiry or submission (**done**) |
| Session hijack / cross-candidate access | Per-exam-session HttpOnly, SameSite=Strict, Secure cookie issued to the creating browser; 256-bit random tokens, only SHA-256 hashes stored; every session route checks the cookie matches that session (**done**). Known limit: a candidate who changes browsers mid-exam cannot re-enter (no re-issue flow yet); after time is over the invigilator can submit their saved answers, so the signed record and PDFs are still produced |
| Invigilator impersonation | Separate `az_inv` cookie from passcode login; scrypt + constant-time compare; 5 failures / 15 min lockout per client address; 30 min idle + 8 h absolute expiry; logout revokes server-side (**done**). Lockout is per-process memory and keyed on the direct peer address |
| Role confusion | Student and invigilator routes accept only their own role's cookie (tested both directions) (**done**) |
| CSRF | SameSite=Strict cookies; JSON bodies; no state-changing GETs (**done**) |
| Invigilator over-reach / privacy | Dashboard is read-only over exam data, except submitting an exam whose time is over: answers are already locked then, so it cannot end an exam early or change answers, and the `SUBMITTED` entry records `submitted_by: invigilator`; scratchpad text, scratchpad-adding commands and promoted rough-work transcripts are redacted server-side before leaving the API; policy events worded neutrally (**done**) |
| Voice token abuse | Wispr client tokens limited to 30 per session per 10 minutes (**done**) |
| Audio privacy | Zero audio retention: audio exists only in browser memory while a key is held and goes directly to the speech provider; the backend never receives audio. Both providers process audio externally — disclosed on screen (**done**) |
| Wispr org key leakage | Key used only server-side to mint per-session client JWTs (900 s default); browser bundle verified to contain no keys (**done**). Token minting is rate-limited per session |
| Speech provider outage / mic failure | State machine: Wispr failure → automatic Web Speech fallback (same utterance); mic denial/fault → ERROR with Retry; no network → OFFLINE. Answers are server-side and never touched by voice failures; keyboard typing always works (**done**) |
| Recognition context abuse | Only the invigilator-frozen dictionary is sent as `dictionary_context` (**done**) |
| Secret leakage to browser | All keys server-side; frontend calls same-origin `/api` only (**done**) |
| PDF rendering abuse (injected markup/script, SSRF) | All values HTML-escaped; math passed via data attribute to KaTeX with `trust: false`; render page aborts every non-`file://` request; PDFs only after submission; stored AES-GCM encrypted with SHA-256 exposed; made one at a time with at most 8 requests waiting, so downloads cannot exhaust memory or stall running exams (**done**, per process) |
| Accessibility regressions | axe-core (WCAG 2.2 AA + AAA contrast, rule explicitly enabled) runs on every screen in E2E, with a sanity test proving the scanner fires (**done**) |
