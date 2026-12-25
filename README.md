<div align="center">

# Assist Zero

**Voice-first digital exam scribe for blind and low-vision students.**  
*The student supplies every word. The AI never answers. Every action is signed, so examiners can check instead of trust.*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-assist--zero.netlify.app-2ea44f?style=for-the-badge)](https://assist-zero.netlify.app)
[![API Docs](https://img.shields.io/badge/API%20Docs-Swagger-009688?style=for-the-badge)](https://assist-zero.onrender.com/docs)
[![Python](https://img.shields.io/badge/Python-3.12+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)

</div>

---

## Live deployment

| Service | URL | Notes |
| :--- | :--- | :--- |
| **Exam workstation** | https://assist-zero.netlify.app | Candidate setup and exam console (Netlify) |
| **Invigilator dashboard** | https://assist-zero.netlify.app/invigilator | Passcode-protected; see [Passcodes](#passcodes) |
| **Mirror** | https://assist-zero-1.onrender.com | The same app on a Render static site |
| **Backend API (Swagger)** | https://assist-zero.onrender.com/docs | FastAPI on Render; both frontends proxy `/api/*` to it |

> **Free-tier notice:** the backend runs on Render's free tier. After 15 minutes without traffic it sleeps, and the first request can take about 50 seconds while it wakes. If the first page load shows a connection error, wait a minute and retry.

---

## The problem

Blind and low-vision students in India sit written exams through human scribes. Scribes are hard to find, mishear technical words, cannot write equations or code, and leave no record of who actually wrote the answer. General AI tools are not allowed in exam halls, because they can generate or hint at answers.

## The solution

Assist Zero lets the student write the exam themselves, by voice, and proves that the AI never helped. It separates two kinds of speech:

* **DICTATE** writes the student's words into the answer, word for word. No AI is involved.
* **COMMAND** is a remote control. It can move between questions, read back, edit and mark for review. The AI may only pick one of six fixed tools, and it can never add words of its own.

Every action is written to a signed, tamper-evident audit trail that the invigilator can verify in one click, and that anyone can re-check with only a public key.

```mermaid
flowchart TD
    A["<b>Student voice / keyboard</b>"]:::input --> B{"<b>Hold DICTATE or COMMAND</b>"}:::decision

    B -->|"DICTATE"| C["<b>Wispr Flow / browser speech</b>"]:::dictate
    C --> D["<b>Verbatim answer</b><br/>spoken punctuation, maths and code formatted, never solved"]:::safe

    B -->|"COMMAND"| F{"<b>Policy guard</b><br/>deterministic rules"}:::decision
    F -->|"Request for answers or hints"| G["<b>Refused in the student's language, logged</b>"]:::blocked
    F -->|"Allowed"| E["<b>Intent router</b><br/>Claude picks 1 of 6 tools, or offline rules"]:::command
    E -->|"Navigate / read back / edit"| D

    D --> H[("<b>Signed audit ledger</b><br/>SHA-256 chain + Ed25519, AES-256-GCM at rest")]:::audit
    G --> H
    H --> I["<b>Invigilator dashboard, answer script & audit certificate PDFs</b>"]:::output

    classDef input fill:#1e293b,stroke:#94a3b8,stroke-width:2px,color:#ffffff
    classDef decision fill:#312e81,stroke:#818cf8,stroke-width:2px,color:#ffffff
    classDef dictate fill:#0f766e,stroke:#2dd4bf,stroke-width:2px,color:#ffffff
    classDef command fill:#1d4ed8,stroke:#60a5fa,stroke-width:2px,color:#ffffff
    classDef safe fill:#15803d,stroke:#4ade80,stroke-width:2px,color:#ffffff
    classDef blocked fill:#b91c1c,stroke:#f87171,stroke-width:2px,color:#ffffff
    classDef audit fill:#4c1d95,stroke:#c084fc,stroke-width:2px,color:#ffffff
    classDef output fill:#0f172a,stroke:#38bdf8,stroke-width:2px,color:#ffffff
```

---

## Key features

* **Hold-to-talk voice control.** Hold **Hold to dictate** (`Ctrl+Shift+D`) or **Hold for command** (`Ctrl+Shift+K`), speak, and release. These two keys can be changed in setup.
* **Keyboard shortcuts for moving around.** `Ctrl+Shift+Q` reads the question aloud. `Ctrl+Shift+Right` or `Down` moves to the next question, and `Ctrl+Shift+Left` or `Up` to the previous one.
* **Made for phones.**
  * A bottom touch bar on phones and tablets gives **Previous**, **Read** and **Next**, plus hold-to-talk **Dictate** and **Command**. The touch controls keep working in Blindfold mode.
  * Hold buttons ignore long-press menus, text selection and scrolling, and the question list uses two columns on small screens.
  * The app can be installed to an Android home screen.
* **Verbatim dictation.** Spoken punctuation ("comma", "full stop", "new paragraph") becomes punctuation, and nothing else changes. Spoken maths becomes typeset notation ("T of n equals 2 T of n over 2 plus n" → T(n) = 2T(n/2) + n), and spoken code becomes Python. Neither is ever solved, completed or corrected.
* **Zero-assist policy guard.** A deterministic guard refuses requests for answers, hints, formulas, explanations or code fixes before any AI sees them. Refusals are logged neutrally, not as an accusation. Edits of the student's own words, such as "replace prove with show", are never refused. Claude only routes commands to one of six tools, and every word it passes on must be copied exactly from what the student said. Without `ANTHROPIC_API_KEY`, offline rules route commands instead.
* **Pre-exam word list.** The invigilator approves the technical terms the speech engine should expect, such as "Dijkstra", and freezes the list with the approval passcode. That approval, including the exam time, becomes entry #1 of the audit trail.
* **Signed, encrypted audit trail.**
  * Every entry is SHA-256 hash-chained and Ed25519-signed, and the final root is signed at submission.
  * Answers, the scratchpad and audit payloads are encrypted with AES-256-GCM.
  * [`verify_audit.py`](verify_audit.py) re-checks a whole exam with only the public key, without decrypting anything.
* **Invigilator dashboard.**
  * Live progress and an audit feed that refreshes every 3 seconds, showing each change as a diff.
  * Refused requests are marked. One click re-checks every hash and signature.
  * The student's private scratchpad is never shown.
  * If a candidate's browser is gone after time is over, the invigilator can submit the exam on their behalf.
* **Fair timing.**
  * The timer runs on the server and includes compensatory time: 20 minutes per hour by default, rounded the same way the setup screen shows it.
  * Audio alerts announce the time left.
  * Typing autosaves at least every 5 seconds. When time runs out, the answer box closes, and the last typed and spoken words have 5 more seconds to arrive, so a slow network does not lose them.
* **Accessible by design.**
  * Display: contrast themes, font size and zoom.
  * Speech: screen-reader mode, and an adjustable read-back speech rate with a Preview button.
  * Blindfold mode (`Alt+Shift+B`) hides the screen while everything else keeps working.
* **Multilingual.** English, Hinglish, Hindi and Kannada. Word counts and integrity checks handle Indic vowel signs, and the PDFs use Noto Indic fonts.
* **PDF documents.** An official answer script and an invigilator audit certificate, rendered by headless Chromium.
* **Privacy.** No audio is ever recorded or stored. Audio goes straight from the browser to the speech provider, and only the text is kept.

---

## What's new

**Android phones** ([kanikarawat27/assist-zero#4](https://github.com/kanikarawat27/assist-zero/pull/4))
* A bottom touch bar on phones and tablets: Previous, Read, Next, and hold-to-talk Dictate and Command.
* Touch controls in Blindfold mode, since phones have no keyboard shortcuts.
* Hold buttons no longer get cancelled by long-press menus, text selection or scrolling.
* A two-column question list on small screens.
* The app can be installed to an Android home screen: web app manifest, icon and theme colour.
* New keyboard shortcuts: `Ctrl+Shift+Q` reads the question, and `Ctrl+Shift+Arrow` moves between questions.
* `npm run dev:phone` and `npm run phone:preview` for testing on a real or emulated phone (see [Run it locally](#run-it-locally)).

**Exam-day safety**
* Approvals on the candidate's screen have their own passcode, which does not open the dashboard. Set `APPROVAL_PASSCODE_HASH` as well (see [Passcodes](#passcodes)).
* The approval screen shows the exam time the candidate entered, and the approval signs it.
* Typing around a voice action can no longer erase the spoken words. If typing cannot be saved, dictation, commands and **Submit** say so and wait instead of continuing without it.
* PDFs are made one at a time, so a class downloading together no longer runs the server out of memory.
* Words typed or spoken right up to the end are kept. Before, the last seconds of typing could be lost on a slow network, and so could everything a student was still saying when time ran out.

**Earlier fixes** ([`fd7ae8e`](https://github.com/bhavik-J/assist-zero/commit/fd7ae8e))
* Compensatory time now rounds half up on the server, matching the setup screen. A 50-minute paper at 15 min/hour gets 63 minutes, not 62.
* Voice edits that contain words like "prove", "formula" or "hint" (for example "replace prove with show") are no longer refused and logged as help requests.
* Invigilators can submit an exam whose time is over when the candidate's browser is gone. The signed record and PDFs can then still be produced, and the audit trail records who submitted.

**Audit fixes** ([#3](https://github.com/bhavik-J/assist-zero/pull/3), [#4](https://github.com/bhavik-J/assist-zero/pull/4))
* Typing saves at least every 5 seconds, even when the student never pauses.
* Simultaneous PDF downloads no longer fail.
* Wrong passcodes lock out only the person who typed them, even behind Render's proxy (`TRUSTED_PROXY_HOPS`, default 1 on Render).
* Dashboard refreshes re-verify only new audit entries, which makes them much faster. **Verify chain integrity** still checks everything.
* The Wispr Flow MCP glossary import now needs a passcode.
* Hindi and Kannada word counts and integrity checks are correct.
* A blocked microphone no longer causes an unhandled error, and the site has a favicon.

**Reliability** ([#1](https://github.com/bhavik-J/assist-zero/pull/1), [#2](https://github.com/bhavik-J/assist-zero/pull/2))
* The voice Preview and read-back speech work reliably. If the browser's speech gets stuck, the text goes to the screen reader instead, and Preview warns when the browser cannot speak.
* A lost session (server restart, or a different browser) shows a clear explanation.
* The server refuses to start with an external database unless fixed encryption and signing keys are set, so stored answers can never become unreadable.

**Deployment**
* The frontend is also deployed on Netlify ([`frontend/netlify.toml`](frontend/netlify.toml)), with `/api` proxied to the Render backend.

---

## Try the demo

1. Open **https://assist-zero.netlify.app** and click **Start demo exam**. This uses the simulated profile *Ananya Rao* and the sample GATE Computer Science paper.
2. Check the exam time, enter the [approval passcode](#passcodes) and click **Approve & freeze** to lock the word list.
3. Click **Go to exam console**, then **Start exam**.
4. Hold **Hold to dictate** and speak an answer. On a phone, use the touch bar at the bottom of the screen.
5. Hold **Hold for command** and try "go to question 2", "read my answer" or "replace *a word* with *another word*".
6. To see a refusal, ask "what is the answer to question 2".
7. In another browser, open **/invigilator** and sign in with the dashboard passcode to watch the live feed. Click **Verify chain integrity**.
8. Back on the exam, click **Submit exam**, then download the answer script and audit certificate.

---

## Passcodes

There are two, because the candidate's browser can read anything typed on the candidate's screen:

| Passcode | Typed on | What it opens | Setting |
| :--- | :--- | :--- | :--- |
| **Dashboard** (labelled "Invigilator passcode") | `/invigilator`, on the invigilator's own device | Every exam on the dashboard | `INVIGILATOR_PASSCODE_HASH` |
| **Approval** | The candidate's screen, before the exam | Approves the word list and exam time, and unlocks the Wispr Flow glossary import. Nothing else | `APPROVAL_PASSCODE_HASH` |

Never type the dashboard passcode on a candidate's screen. Change the approval passcode between sittings, because a candidate who has seen it could approve a later exam. Five wrong attempts lock that client out for 15 minutes.

* **Not configured (development and the demo):** the backend makes up a random passcode for each empty setting at every start and prints it in its log. On Render, open the backend service's **Logs** and search for `this run only`. Both change every time the backend restarts.
* **Your own passcodes:** choose two different ones and store only their scrypt hashes.

  ```bash
  cd backend && uv run python -m app.security hash 'your-passcode'
  ```

  Run it once for each, and put the printed `scrypt$…` values in the two settings. The backend refuses to start if both hold the same value. If they are hashes of the same word, the dashboard refuses that word until you set a new dashboard passcode.

---

## Run it locally

Requirements: Python 3.12+ with [uv](https://docs.astral.sh/uv/), and Node.js 22.

```bash
# Backend: http://localhost:8000 (API docs at /docs)
cd backend
uv sync
uv run playwright install chromium   # needed only for the PDFs
uv run uvicorn app.main:app --reload
```

```bash
# Frontend: http://localhost:5173 (proxies /api to the backend)
cd frontend
npm install
npm run dev
```

**On a phone:**
* Run `npm run dev:phone` and open `https://<your computer's IP>:5174` on an Android phone on the same Wi-Fi.
* It is served over HTTPS because Chrome only allows the microphone on secure pages, and the sign-in cookies are Secure. Accept the warning for the self-signed development certificate.
* To see the app in an emulated Android phone window on your laptop instead, keep `dev:phone` running and run `npm run phone:preview`.

With no configuration, the backend uses SQLite (`backend/assist_zero.db`), generates development keys in `backend/.keys/`, and prints two development [passcodes](#passcodes). Copy [`.env.example`](.env.example) to `.env` in the repo root to change anything.

---

## Configuration

| Variable | What it is for | When empty |
| :--- | :--- | :--- |
| `DATABASE_URL` | Postgres for persistent exams | SQLite; on Render it is wiped at every restart |
| `AUDIT_SIGNING_KEY`, `AUDIT_ENCRYPTION_KEY` | Fixed Ed25519 signing key and AES-256-GCM key (base64, 32 bytes). **Required with `DATABASE_URL`** | Development keys in `backend/.keys/` |
| `INVIGILATOR_PASSCODE_HASH` | Your own dashboard passcode | A random passcode at every start |
| `APPROVAL_PASSCODE_HASH` | Your own approval passcode, typed on candidates' screens. Must be a different one | A random passcode at every start |
| `TRUSTED_PROXY_HOPS` | Proxies in front of the backend, so lockouts count per person | 1 on Render, 0 elsewhere |
| `ANTHROPIC_API_KEY` | Claude routing for COMMAND mode | Offline rules |
| `WISPR_API_KEY` | Wispr Flow real-time speech | Browser speech recognition |
| `PDF_CHROMIUM_PATH` | Your own Chromium for PDFs | Playwright's Chromium |

To generate a key, run this once for each of the two keys:

```bash
python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"
```

Every other setting is described in [`.env.example`](.env.example).

---

## Testing

```bash
cd backend && uv run pytest -q                                 # API, ledger, grammars, policy, PDFs
cd frontend && npm test && npm run typecheck && npm run lint   # unit tests, types, lint
cd frontend && npm run e2e                                     # Playwright end-to-end in Chromium
```

The end-to-end suite starts its own backend, a mock Wispr Flow server and Vite.

---

## Deployment

### Backend: Render (Docker web service)
* **Root directory:** `backend`.
* **Runtime:** Docker. `backend/Dockerfile` includes Playwright Chromium and the Noto Indic fonts.
* **Environment:**
  * For real use, set `DATABASE_URL` (Postgres), `AUDIT_ENCRYPTION_KEY`, `AUDIT_SIGNING_KEY`, `INVIGILATOR_PASSCODE_HASH` and `APPROVAL_PASSCODE_HASH`. Without a database, every restart deletes all exams.
  * For real use, also choose a plan with at least 1 GB of memory. Making a PDF takes the server to about 500 MB, and the free plan has only 512 MB.
  * Add `ANTHROPIC_API_KEY` and `WISPR_API_KEY` as needed.

### Frontend: Netlify
[`frontend/netlify.toml`](frontend/netlify.toml) sets up the build (`npm run build`, publishing `dist`). It also proxies `/api/*` to the Render backend, which keeps sign-in cookies first-party, and serves `index.html` for every app route. Connect the repo with base directory `frontend`.

Netlify adds a proxy in front of Render's. After one passcode attempt through Netlify, read the backend log's `X-Forwarded-For` line. If it lists one more address than before, raise `TRUSTED_PROXY_HOPS` by one.

### Frontend: Render static site (alternative)
* **Root directory:** `frontend`. **Build command:** `npm install && npm run build`. **Publish directory:** `dist`.
* **Rewrites**, in this exact order:

| Order | Source | Destination | Action |
| :---: | :--- | :--- | :--- |
| **1** | `/api/*` | `https://assist-zero.onrender.com/api/*` | `Rewrite` |
| **2** | `/*` | `/index.html` | `Rewrite` |

---

## Verify an exam independently

The audit certificate PDF lists the session, the final root hash and the public key. Anyone can re-check the exam without access to the answers:

1. In the candidate's browser, open `/api/sessions/<session-id>/audit/export` and save it as `bundle.json`. The route needs that browser's session cookie.
2. Run the verifier with the public key printed on the certificate, so you don't have to trust the key inside the bundle:

```bash
pip install cryptography
python verify_audit.py bundle.json --public-key <key from the certificate>
```

Any edited, deleted or reordered entry makes the check fail.

---

## Project structure

```text
assist-zero/
├── backend/
│   ├── app/              # FastAPI app: routes, executor, policy guard, router, grammars, audit ledger, PDFs
│   ├── data/             # Sample GATE CS paper and simulated candidate profiles
│   ├── migrations/       # Alembic migrations
│   ├── tests/            # pytest suite, plus the mock Wispr Flow server used end to end
│   ├── Dockerfile        # Production image: Python 3.12, Playwright Chromium, Noto fonts
│   └── pyproject.toml    # uv dependencies
├── frontend/
│   ├── src/              # React pages: setup, word-list approval, exam console, invigilator dashboard
│   ├── e2e/              # Playwright end-to-end tests
│   ├── public/           # Web app manifest and icon (installable on Android)
│   ├── scripts/          # Phone preview window (npm run phone:preview)
│   └── netlify.toml      # Netlify build, /api proxy and app-route fallback
├── audit/                # Audit report, demo script, judge prep and deployment notes
├── THREAT_MODEL.md       # What is protected, how, and the known limits
├── verify_audit.py       # Standalone audit-chain verifier (needs only `cryptography`)
└── .env.example          # Every setting, with defaults and how to generate keys
```
