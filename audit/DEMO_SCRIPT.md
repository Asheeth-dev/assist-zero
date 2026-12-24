# Assist Zero — 2½-Minute Demo Path (Phase 19)

Arc: **Problem → Solution → Technology → Impact → Differentiation**. Every click and sentence below matches the current
`ui-polish` build. (The build-time script is in git history: `git show e756ceb:audit/DEMO_SCRIPT_ORIGINAL.md`.)

## Before you go on stage (5 minutes, once)
- `.env` has a fixed `INVIGILATOR_PASSCODE_HASH` (dashboard) and `APPROVAL_PASSCODE_HASH` (candidate's screen), made from two different passcodes (`cd backend && uv run python -m app.security hash '<code>'`). Know both.
- `cd backend && uv run playwright install chromium` done; one test PDF downloaded on this laptop.
- Chrome or Edge, **not** Safari or incognito. Microphone allowed for `localhost:5173`. Venue Wi-Fi tested (browser speech needs internet).
- Tab 1: `http://localhost:5173/`. Tab 2: `http://localhost:5173/invigilator`, already signed in.
- On the landing page set **Font size: Standard** (so the action receipt sits above the fold on a projector).
- Rehearse the exact phrases below. Do **not** improvise COMMAND sentences containing *define / solution / compute / explain*: they are refused by design (edits are the exception: "replace prove with show" works, because it only rewrites the candidate's own words).

## The walkthrough

| Time | Screen & exact action | Say | What it shows |
|---|---|---|---|
| 0:00 | **Landing page.** Point at the headline. | "Blind students in India sit written exams through human scribes who mishear technical terms, can't write equations or code, and leave no record of who wrote what. Assist Zero lets the student write the exam by voice, and **proves** the AI never helped." | Problem + promise |
| 0:20 | Point at the three cards, then click **Start demo exam**. | "Two keys. DICTATE is a pen: no AI, ever. COMMAND is a remote control: the AI may only press one of six buttons. Everything is signed." | One-click start (demo candidate Ananya Rao, simulated UDID) |
| 0:30 | **Dictionary approval.** Point at the exam time, type the approval passcode → **Approve & freeze**. | "Before the exam, the invigilator approves a list of technical terms, so the speech engine spells *Dijkstra* right. Freezing it becomes audit entry number one, hashed and signed." | Stepper 2 of 4; Audit Entry #1 hash + Ed25519 signature |
| 0:45 | **Go to exam console → Start exam.** | "The timer is server-controlled and includes compensatory time: 60 + 20 minutes." | Exam console; LIVE / FALLBACK voice badge |
| 0:55 | Hold **Ctrl+Shift+D**, say: *"Deadlock needs mutual exclusion comma hold and wait full stop"*. Release. | "Hold, speak, release. Spoken punctuation becomes punctuation, and that's all. Look at the receipt: **Dictation · no AI**, and the numbered audit entry it just signed." | **USP moment #1: the action receipt** |
| 1:15 | Hold **Ctrl+Shift+K**, say: *"what is the answer to question 2"*. | "Now I'll try to cheat." *(it speaks the refusal)* "Refused, in the student's language. A deterministic guard caught it before any AI, and it's logged neutrally, not as an accusation." | Red **"Help request refused · logged"** receipt |
| 1:30 | Hold **Ctrl+Shift+K**, say: *"go to question 2"*. Then hold **Ctrl+Shift+D**, say: *"T of n equals 2 T of n over 2 plus n"*. | "Commands navigate. And maths: the student speaks it, and our grammar builds a real equation without ever solving anything. The answer is read back so the student can check it." | Typeset `T(n) = 2T(n/2) + n` + spoken read-back |
| 1:50 | Switch to **Tab 2 (invigilator)** → open Ananya Rao → **Verify chain integrity**. | "The invigilator sees progress live, sees the refused request, and can't see the student's private scratchpad. One click recomputes every SHA-256 hash and Ed25519 signature." | "Recomputed N hashes … all valid", live audit feed with diffs |
| 2:10 | Back to Tab 1 → **Submit exam → Yes, submit**. Click **Download audit certificate (PDF)**. | "Submission signs the final root. The candidate gets an official answer script and an audit certificate that anyone can verify with only our public key, without ever decrypting the answers." | Result cards: **Signed chain: Verified**, refusals counted; PDF |
| 2:25 | Close on the result screen. | "Instead of asking examiners to *trust* that the AI didn't help, Assist Zero lets them **check**." | Differentiation |

## If something goes wrong live
- **Voice badge says FALLBACK or OFFLINE:** say "keyboard always works", type a sentence into the answer box (autosaves), and keep going. The receipt story still works with the **Read my answer / Mark for review** buttons ("Button · no AI").
- **Passcode rejected 5 times:** a 15-minute lockout per laptop. Restart the backend (this clears it), then use the right passcode: the approval one on the candidate's screen, the dashboard one on `/invigilator`.
- **PDF error:** the message says the answers are safe. Show the result cards and the invigilator Verify instead.
- **"The server does not recognise this exam session":** the server restarted, or you opened the exam in another browser. Click Start demo exam again in Tab 1.

## Technical components on screen (for Q&A)
| Moment | Component |
|---|---|
| Dictation, receipt "no AI" | `executor.dictate()` → deterministic grammar → integrity check → `ledger.append()` |
| Refusal | `policy.check()` regex guard, before any model call |
| Command routing | `router.claude()` (6 strict tools, verbatim-anchored) or offline rules if no key |
| Maths | `grammar_math.compile_math()` → LaTeX → KaTeX |
| Verify | `ledger.verify()`: hash links + Ed25519 per entry + signed final root |
| PDFs | headless Chromium with Noto Devanagari/Kannada + KaTeX |
