# Assist Zero — UI Polish Report (Phase 18)

Branch `ui-polish`, 8 commits on top of baseline `8913249`. Full frontend diff: `git diff 8913249 e756ceb -- frontend`.
Every phase was built, type-checked, tested and committed separately; any commit can be reverted on its own.

## Design direction (Phase 2)
Keep the calm, high-contrast exam-hall look the app already had (dark slate, AAA tokens, three themes). No gradients,
glass or stock imagery. Spend the polish on **making the product's core claim visible**: every voice action shows
whether AI touched it and which signed audit entry recorded it. The audience is examiners, invigilators and accessibility
judges, so clarity and trust beat decoration.

## UI/UX before (main weaknesses, observed in screenshots)
1. The 3-card "DICTATE / COMMAND / LEDGER" explainer repeated on **every** page. In the exam console it pushed the
   voice controls (the core feature) far below the fold.
2. The landing page was a long setup form. The only call to action was at the very bottom, and there was no problem statement.
3. The "AI never writes answers" guarantee was invisible during the exam; only the invigilator could see it in the log.
4. The hold-to-talk buttons were small and secondary-styled, below the answer box. The busy state said only "PROCESSING".
5. The result screen was two raw hashes and two buttons.
6. Error text leaked internals: `candidate_name: …`, a student told to run `uv run playwright install chromium`, and a
   wrong-browser 401 with no next step.
7. The invigilator list overflowed the page by 332 px on phones.
8. The light theme's green badge on a raised notice was 6.83:1 (AAA needs 7:1). It was pre-existing, never scanned.

## UI/UX after (what changed, by commit)
| Commit | Change | Why |
|---|---|---|
| `8ffb001` | Landing hero: one-line promise, one-line problem, three cards (DICTATE / COMMAND / PROOF), **one primary CTA "Start demo exam"** (one click, simulated profile). Explainer removed from all other pages. 4-step progress stepper (Setup → Dictionary approval → Exam → Submitted). | A judge answers "what / who / how do I try it" in 5 seconds; no wondering what's next. |
| `e5475c1` | Exam console: **Voice panel moved above the answer**. DICTATE is a large primary button and COMMAND a large outlined amber button, each with its shortcut shown. Contextual busy text ("Writing your words into the answer…", "Checking and routing your command…"). **Action receipt** under every response. Sticky bar fits one row. | The core interaction is above the fold and the USP is visible on every action. |
| `2bd1fa1` | Result screen: stepper, four stat cards (**Questions answered · Audit entries · Signed chain Verified/Invalid · Help requests refused**), PDFs as the actions, hashes moved into an expandable "Cryptographic record". | Scannable outcome instead of hashes; verification shown to the candidate too. |
| `94022b7` | Human error messages: wrong browser ("Use the browser that started this exam, or start a new one from the home page"); PDF renderer missing ("Your submitted answers are safe; ask the invigilator…"); field names without underscores; "Rendering signed PDF…"; Retry → "Try again". | What happened + what to do + retry; no internals shown to candidates. |
| `c4db40c` | Fixed the 375 px overflow (absolutely positioned screen-reader labels escaped the table's scroll box). Exam bar is sticky only from tablet up; shortcut chips are hidden on phones. | No horizontal scroll anywhere; more room on small screens. |
| `fc3a4ba` | Hover/press feedback on the shared button styles; pulsing mic while a talk key is held. | Feedback only where it shows state. Honours reduced-motion. |
| `a92dc17` | Transitions limited to shadow/border/transform (never colour). | Caught by the axe gate: colour fades during theme switches briefly failed AAA. |
| `57f22e0` | Light-theme `--ok` #065f46 → #064e3b. | Brings the LOCKED badge from 6.83:1 to AAA. A darker green only raises contrast elsewhere. |

### Logic boundary (Phase 16): confirmed by `git diff 8913249 HEAD`
- `backend/` (schema, Claude prompt, auth, API, ledger): **0 files changed**.
- `package.json` / lockfile: **0 changes**, no new dependency.
- API calls: one new **read-only** call to an existing endpoint, `GET /api/sessions/{sid}/audit/verify`, on the result
  screen only (flagged before implementing). The "Start demo exam" button reuses the form's existing `POST /api/sessions`
  call with simulated-profile values (also flagged).

### Performance (Phase 15)
| Asset | Before | After |
|---|---|---|
| Main JS | 209.49 kB (69.09 gz) | 212.52 kB (69.93 gz) |
| Exam console chunk | 284.88 kB (86.01 gz) | 288.76 kB (87.29 gz) |
| Main CSS | 17.49 kB | 21.33 kB (5.20 gz) |
No images, fonts or libraries were added. The only animation is CSS `animate-pulse` on one icon while recording.

### Verification (Phase 17)
- Playwright E2E: **17/17 passed**, including axe WCAG 2.2 AA + **AAA contrast in all three themes**, the 375 px no-scroll
  test, the full DICTATE/COMMAND/six-tool flow, PDFs, the invigilator dashboard with tamper detection, red-team input and voice fallbacks.
- Extra axe scan of the new result screen in dark / high / light: **no violations** (after `57f22e0`).
- Backend pytest **102 passed**; Vitest **30 passed**; TypeScript 0 errors; build OK; oxlint 0 errors (7 `set-state-in-effect`
  warnings, one more than baseline, from the result screen's verify call; same pattern as the existing ones).
- Live journey (mock Wispr voice, real API) at **375 / 768 / 1024 / 1280 / 1440 px**: completed every time. The only console
  errors are the two expected 401s from the dashboard's "am I signed in?" check before login. Zero horizontal overflow.

## Demo experience (what a judge sees)
1. A landing page that states the problem and the promise, with one green "Start demo exam" button.
2. The invigilator approves the dictionary, and the screen shows "Audit Entry #1" with its hash and signature.
3. An exam console where holding one key turns speech into the answer. Each action prints a receipt:
   **"Dictation · no AI · append_answer · Audit entry #4 · hash-chained · Ed25519-signed"**.
4. Asking "what is the answer to question 2" gives a spoken refusal and a red **"Help request refused · logged"** receipt.
5. Spoken maths ("T of n equals 2 T of n over 2 plus n") appears as typeset LaTeX.
6. Submit shows "Signed chain: **Verified**" and two PDFs. The invigilator dashboard re-verifies every hash in one click.

## Wow factor
**The action receipt.** Every action carries its own proof of provenance. Dictation says "no AI"; a command says whether
offline rules or Claude routed it; a help request says "refused · logged". Each one names the signed audit entry it created.
It is not decoration: it is the API's own `router` / `tool` / `audit_seq` fields, the same data the invigilator later verifies.
Second moment (already in the product): the invigilator presses **Verify chain integrity** and sees "Recomputed N SHA-256
hashes … all valid". On the E2E tamper test, the same button names the edited entry.

## Remaining UX issues (not fixed, deliberately)
- Default font is "Large" (19 px). At 1280×720 the receipt is just below the fold. **Demo workaround:** pick Font size
  "Standard" on the landing page before clicking Start demo.
- The header tagline repeats the hero's message on the landing page (kept because it brands every other page).
- The setup form is still long. It's now secondary to the one-click demo, so it was left intact.
- The invigilator dashboard was only fixed for phone overflow. Its layout is functional but unpolished.
- The PDF button shows "Rendering signed PDF…" with no time estimate (first render launches Chromium, a few seconds).
- No real screen-reader (NVDA/VoiceOver) pass. axe is automated only.

## Do not touch before the hackathon
- `backend/` entirely (ledger, executor, router/prompt, policy guard, auth): tested and unchanged by this pass.
- `voice/` engine, Wispr/Web Speech providers, `public/pcm-worklet.js`.
- `components/exam/Workspaces.tsx` (KaTeX, code view, chart + table) and `Blindfold.tsx`.
- The ExamPage load/autosave/recovery logic (the race fix is guarded by a dedicated E2E test).
- Colour tokens in `index.css`: every pair is AAA-verified by the test suite; change one and re-run `npm run e2e`.
