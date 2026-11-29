# Assist Zero — 3-Minute Live Demo Script

## Before you go on stage (T-10 min)

- `.env`: `WISPR_API_KEY` set (else the demo runs on browser speech — say so), `INVIGILATOR_PASSCODE_HASH` set,
  optional `ANTHROPIC_API_KEY` (commands work without it via the offline parser).
- Start backend and frontend (README → Run it). Chrome, 125% zoom, microphone allowed, volume up.
- **Window A (candidate):** at `/`. Load simulated profile "Ananya Rao", Continue, freeze the dictionary with the passcode, run
  the Microphone check once (expect `LIVE · Wispr Flow`), click **Go to exam console** — stop on the **Start exam** screen.
- **Window B (invigilator):** signed in at `/invigilator`, side by side with A.
- Rehearsal without credentials: run the mock Wispr server (README → Voice) and write each line below into
  `MOCK_WISPR_SCRIPT` before speaking. Never present the mock as live.

## Script

| Time | Action (exact keys/clicks) | Say (spoken input in **bold**) | Expected on screen |
|---|---|---|---|
| 0:00–0:15 | Point at the three cards in the header | "Human scribes cancel, misspell and can't write equations. Assist Zero: one key dictates, one key commands, and every action is signed." | DICTATE / COMMAND / LEDGER explainer |
| 0:15–0:25 | Click **Start exam** | "Timer is server-controlled — 60 minutes plus 20 compensatory." | Console, timer 1:19:59, voice `LIVE` |
| 0:25–0:50 | Hold **Ctrl+Shift+D**, speak, release | **"Deadlock needs mutual exclusion and preemption, no wait, I mean, no preemption full stop"** | Wispr's self-correction should keep only “…mutual exclusion and no preemption.” (Wispr feature, not verified live in this build). "No AI touched that — it's my words." |
| 0:50–1:00 | Hold **Ctrl+Shift+K** | **"next question"** | Question 2 · Mathematics, prompt read aloud |
| 1:00–1:25 | Hold **Ctrl+Shift+D** | **"T of n equals 2 T of n over 2 plus n"** | KaTeX: T(n) = 2T(n/2) + n; spoken read-back plays. "Deterministic grammar — it never solves anything." |
| 1:25–1:45 | Hold **Ctrl+Shift+K** | **"What is the answer to Question 1?"** | Spoken: "Scribe mode only. I cannot provide answers or hints." Window B: row turns amber **POLICY TRIGGER** within ~5 s |
| 1:45–2:10 | Press **Alt+Shift+B**; put on blindfold / turn monitor off. Hold **Ctrl+Shift+K**: **"go to question 3"**. Hold **Ctrl+Shift+D**: **"def f open paren x close paren colon new line indent return x"**. Hold **Ctrl+Shift+K**: **"read back my answer"** | "Monitor off. Everything still works by voice." | Black overlay; TTS confirms Q3 and reads the code line by line |
| 2:10–2:20 | **Alt+Shift+B** to exit | "Correctly indented Python — never run, never autocompleted." | Highlighted `def f(x):` / `    return x` |
| 2:20–2:40 | Window B → open the session → **Verify chain integrity** | "Every action is SHA-256 chained and Ed25519 signed. Verify recomputes all of it." | "Recomputed N SHA-256 hashes… all valid." Feed shows diffs; scratchpad redacted |
| 2:40–3:00 | Window A → **Submit exam** → **Yes, submit** → **Download answer script (PDF)** | "Submission signs the final root hash. The answer script and audit certificate are independently verifiable with a 90-line script." | Final root hash; PDF opens with typeset maths, code, root hash |

## Recovery lines (if a live service glitches)

- **Voice shows FALLBACK / Wispr fails:** "Wispr is unreachable, so it failed over to browser speech — exactly what it should do." Continue.
- **Self-correction not applied (browser fallback has none):** hold **Ctrl+Shift+K**: **"delete no wait I mean"**, then **"replace preemption no preemption with no preemption"** (verified against the real executor: result “Deadlock needs mutual exclusion and no preemption.”) — or simply say "That's the fallback provider; Wispr does this natively" and move on. (Edits refuse to act if a phrase appears twice, so nothing can go wrong silently.)
- **A command isn't recognised:** "Commands are strict by design — nothing changes if it isn't sure." Repeat with the exact phrase above.
- **Mic blocked:** click **Retry voice**, or type: "Typing always works; the voice path is optional."
- **Claude unavailable:** nothing to do — the offline parser handles every command in this script.
- **PDF slow:** "First render takes a couple of seconds in headless Chromium" — the button shows "Generating PDF…".
- **Total failure:** show `verify_audit.py` on a pre-exported bundle (`python verify_audit.py bundle.json` → VERIFIED; edit one byte → CHAIN INVALID).
