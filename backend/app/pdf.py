"""Answer Script and Audit Certificate PDFs, rendered by headless Chromium (Playwright `page.pdf()`).

Why Chromium: it shapes Devanagari/Kannada conjuncts correctly with the bundled Noto TTFs (ReportLab does not) and
runs KaTeX for real math typesetting. Every candidate-supplied value is HTML-escaped; math goes in a data attribute
that KaTeX reads with trust disabled; the render page may not load anything but its own local files.
"""

import base64
import html
import re
import threading
import uuid
from collections import Counter
from datetime import UTC, datetime

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import executor, ledger
from .config import BACKEND_DIR, settings
from .grammar_math import compile_math
from .models import Document, ExamSession

ASSETS = BACKEND_DIR / "pdf_assets"
KINDS = {"answer-script": "Official Answer Script", "audit-certificate": "Invigilator Audit Certificate"}
LANG = {"en": "English", "hi": "Hindi", "kn": "Kannada", "hinglish": "Hinglish"}


class PdfUnavailable(RuntimeError):
    pass


CSS = """
@font-face { font-family: Noto; src: url(fonts/NotoSans-Regular.ttf); font-weight: 400; }
@font-face { font-family: Noto; src: url(fonts/NotoSans-Bold.ttf); font-weight: 700; }
@font-face { font-family: NotoDeva; src: url(fonts/NotoSansDevanagari-Regular.ttf); font-weight: 400; }
@font-face { font-family: NotoDeva; src: url(fonts/NotoSansDevanagari-Bold.ttf); font-weight: 700; }
@font-face { font-family: NotoKnda; src: url(fonts/NotoSansKannada-Regular.ttf); font-weight: 400; }
@font-face { font-family: NotoKnda; src: url(fonts/NotoSansKannada-Bold.ttf); font-weight: 700; }
@font-face { font-family: NotoMono; src: url(fonts/NotoSansMono-Regular.ttf); }
* { box-sizing: border-box; }
body { font-family: Noto, NotoDeva, NotoKnda, sans-serif; color: #0f172a; font-size: 10.5pt; line-height: 1.5; margin: 0; }
h1 { font-size: 18pt; margin: 0 0 2pt; } h2 { font-size: 12.5pt; margin: 18pt 0 6pt; border-bottom: 1.5pt solid #0f172a; padding-bottom: 3pt; }
.sub { color: #334155; margin: 0 0 10pt; }
table.meta { border-collapse: collapse; width: 100%; } .meta td { padding: 3pt 6pt; border: 0.75pt solid #94a3b8; vertical-align: top; }
.meta td:first-child { width: 32%; color: #334155; }
.q { break-inside: auto; margin-bottom: 10pt; } .prompt { color: #334155; font-style: italic; }
.answer { border-left: 2.5pt solid #065f46; padding: 4pt 10pt; margin-top: 6pt; white-space: pre-wrap; }
.math { margin: 4pt 0; font-size: 12pt; } .unformatted { color: #78350f; }
pre { font-family: NotoMono, NotoDeva, monospace; font-size: 9pt; background: #f1f5f9; padding: 8pt; white-space: pre-wrap; margin: 6pt 0; }
.ln { color: #64748b; display: inline-block; width: 2.2em; } .kw { font-weight: 700; color: #065f46; } .str { color: #78350f; }
.hash { font-family: NotoMono, monospace; font-size: 8.5pt; word-break: break-all; }
.badge { display: inline-block; border: 1pt solid #065f46; color: #065f46; padding: 0 5pt; font-weight: 700; font-size: 9pt; }
.badge.bad { border-color: #991b1b; color: #991b1b; } .muted { color: #475569; } ol li { margin-bottom: 3pt; }
"""

PY_KW = set("False None True and as assert async await break class continue def del elif else except finally for from "
            "global if import in is lambda nonlocal not or pass raise return try while with yield".split())
_PY = re.compile(r"(#.*$)|(\"(?:[^\"\\]|\\.)*\"?|'(?:[^'\\]|\\.)*'?)|([A-Za-z_]\w*)|(.)", re.S)


def e(v: object) -> str:
    return html.escape("" if v is None else str(v), quote=True)


def code_html(code: str) -> str:
    rows = []
    for i, line in enumerate(code.split("\n"), start=1):
        parts = []
        for m in _PY.finditer(line):
            c, s, w, _ = m.groups()
            t = e(m.group())
            parts.append(f'<span class="muted">{t}</span>' if c else f'<span class="str">{t}</span>' if s
                         else f'<span class="kw">{t}</span>' if w and w in PY_KW else t)
        rows.append(f'<span class="ln">{i}</span>{"".join(parts)}')
    return "<pre>" + "\n".join(rows) + "</pre>"


def meta_table(rows: list[tuple[str, object]], mono: bool = False) -> str:
    cls = ' class="hash"' if mono else ""
    return '<table class="meta">' + "".join(f"<tr><td>{e(k)}</td><td{cls}>{e(v)}</td></tr>" for k, v in rows) + "</table>"


def _when(dt: datetime | None) -> str:
    return dt.astimezone(UTC).strftime("%d %b %Y, %H:%M:%S UTC") if dt else "—"


def _common(s: ExamSession) -> list[tuple[str, object]]:
    return [("Candidate", s.candidate_name),
            ("UDID", f"{s.udid} (simulated profile)" if s.udid and s.udid_simulated else s.udid or "—"),
            ("Examination", f"{s.exam_id} · {s.subject}"), ("Session ID", s.id), ("Language", LANG.get(s.language, s.language)),
            ("Time allowed", f"{s.total_minutes} min ({s.duration_minutes} + {s.total_minutes - s.duration_minutes} compensatory)"),
            ("Started", _when(s.started_at)), ("Submitted", _when(s.submitted_at))]


def answer_script_html(db: Session, s: ExamSession) -> str:
    out = [f"<h1>{e(KINDS['answer-script'])}</h1>",
           f'<p class="sub">{e(executor.exam_or_404(s.exam_id)["title"])}</p>', meta_table(_common(s))]
    for q in executor.questions(s):
        a = executor.answer(db, s.id, q["id"])
        out.append(f'<div class="q"><h2>Question {q["number"]} · {e(executor.TYPE_LABEL[q["type"]])} · {q["marks"]} marks'
                   f'{" · marked for review" if a.marked_for_review else ""}</h2><p class="prompt">{e(q["prompt"])}</p>')
        if not a.content.strip():
            out.append('<p class="muted">Not attempted.</p></div>')
            continue
        if q["type"] == "math":
            lines = []
            for src in (x for x in a.content.split("\n") if x.strip()):
                m = compile_math(src)
                lines.append(f'<div class="math" data-latex="{e(m["latex"])}">{e(src)}</div>' if m["latex"]
                             else f'<div class="math unformatted">Unformatted spoken input: “{e(src)}”</div>')
            out.append('<div class="answer" style="white-space:normal">' + "".join(lines) + "</div>")
        elif q["type"] == "code":
            out.append(code_html(a.content))
        else:
            out.append(f'<div class="answer">{e(a.content)}</div>')
        out.append("</div>")
    out.append("<h2>Integrity</h2>" + meta_table([
        ("Final root hash (SHA-256)", s.final_root_hash), ("Ed25519 signature", s.final_signature),
        ("Dictionary hash (entry #1)", s.dictionary_hash)], mono=True)
        + '<p class="muted">Every word above was dictated or typed by the candidate. Assist Zero formats speech '
          "deterministically and never generates answer content. Verify this script against the signed audit chain "
          "with the steps on the Audit Certificate.</p>")
    return "".join(out)


def certificate_html(db: Session, s: ExamSession) -> str:
    rows = ledger.entries(db, s.id)
    final = {"root_hash": s.final_root_hash, "signature": s.final_signature} if s.final_root_hash else None
    v = ledger.verify(s.id, [ledger.row_dict(r) for r in rows], ledger.public_key_b64(), final)
    payloads = [(r, ledger.decrypt_payload(r)) for r in rows]
    counts = Counter(r.event_type for r in rows)
    routers = Counter(p.get("router") or p.get("mode") for r, p in payloads if r_is_action(r))
    policy = [(r, p) for r, p in payloads if r.event_type in ledger.POLICY_EVENTS]
    status = ('<span class="badge">CHAIN VERIFIED</span>' if v["valid"]
              else '<span class="badge bad">CHAIN INVALID</span> ' + e("; ".join(x["reason"] for x in v["errors"][:3])))
    out = [f"<h1>{e(KINDS['audit-certificate'])}</h1>",
           f'<p class="sub">Generated {e(_when(datetime.now(UTC)))} · {status}</p>', meta_table(_common(s)),
           "<h2>Event summary</h2>",
           meta_table([(k.replace("_", " ").title(), n) for k, n in sorted(counts.items())] + [("Total entries", len(rows))]),
           "<h2>How actions were routed</h2>",
           meta_table([({"none": "Dictation (no AI)", "claude": "Claude intent router (validated)", "offline_rules": "Offline deterministic rules",
                         "policy_guard": "Deterministic policy guard", "ui_button": "On-screen buttons", "KEYBOARD": "Keyboard typing",
                         "PROMOTE": "Scratchpad promotion"}.get(k, str(k)), n) for k, n in sorted(routers.items(), key=lambda x: str(x[0]))]),
           "<h2>Policy events</h2>"]
    if policy:
        out.append(f"<p>{len(policy)} request(s) were declined by the scribe policy and answered with the standard refusal. "
                   "These are logged policy events, not findings of misconduct.</p><ol>"
                   + "".join(f"<li>{e(_when(datetime.fromisoformat(r.timestamp)))} · question {e(p.get('question_id'))} · "
                             f"category: {e(str(p.get('category', '')).replace('_', ' '))}</li>" for r, p in policy) + "</ol>")
    else:
        out.append("<p>No requests were declined by the scribe policy.</p>")
    out += ["<h2>Cryptographic record</h2>",
            meta_table([("Final root hash (SHA-256)", s.final_root_hash), ("Final root signature (Ed25519)", s.final_signature),
                        ("Signing public key (Ed25519)", ledger.public_key_b64()), ("Frozen dictionary hash", s.dictionary_hash),
                        ("Entries verified", f'{v["entries_checked"]} (hash links + signatures)')], mono=True),
            "<h2>Independent verification</h2><ol>"
            f"<li>Obtain the audit bundle for session <span class=\"hash\">{e(s.id)}</span> "
            "(<span class=\"hash\">GET /api/sessions/&lt;id&gt;/audit/export</span>, saved as <span class=\"hash\">bundle.json</span>).</li>"
            "<li>Install the only dependency: <span class=\"hash\">pip install cryptography</span>.</li>"
            "<li>Run <span class=\"hash\">python verify_audit.py bundle.json --public-key &lt;key above&gt;</span>, using the key "
            "published by the exam authority rather than the copy inside the bundle.</li>"
            "<li>Expect <b>VERIFIED</b> and a final root hash identical to the one printed above. Any edited, deleted, reordered "
            "or re-signed entry makes the script report CHAIN INVALID and name the entry.</li>"
            "<li>Answers stay encrypted in the bundle; verification needs only the public key.</li></ol>"]
    return "".join(out)


def r_is_action(r) -> bool:
    return r.event_type in {"ANSWER_APPEND", "ANSWER_EDIT", "KEYBOARD_EDIT", "NAVIGATE", "READ_BACK", "SCRATCHPAD", "POLICY_TRIGGER"}


def render(body: str, title: str) -> bytes:
    doc = (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{e(title)}</title>'
           f'<link rel="stylesheet" href="katex/katex.min.css"><style>{CSS}</style></head><body>{body}</body></html>')
    path = ASSETS / f"_render_{uuid.uuid4().hex}.html"  # in the assets dir so relative font URLs resolve
    path.write_text(doc, encoding="utf-8")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=settings.pdf_chromium_path or None)
            try:
                page = browser.new_page()
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith("file://") else r.abort())
                page.goto(path.as_uri())
                if 'data-latex="' in body:
                    page.add_script_tag(path=str(ASSETS / "katex" / "katex.min.js"))
                    page.evaluate("""document.querySelectorAll('[data-latex]').forEach(el =>
                        katex.render(el.dataset.latex, el, {throwOnError: false, trust: false, output: 'htmlAndMathml'}))""")
                page.evaluate("document.fonts.ready")
                footer = (f'<div style="font-size:7pt;width:100%;text-align:center;color:#475569">{e(title)} · '
                          'page <span class="pageNumber"></span> of <span class="totalPages"></span></div>')
                return page.pdf(format="A4", print_background=True, display_header_footer=True, header_template="<div></div>",
                                footer_template=footer, margin={"top": "16mm", "bottom": "18mm", "left": "16mm", "right": "16mm"})
            finally:
                browser.close()
    except PlaywrightError as err:
        raise PdfUnavailable("The PDF renderer (headless Chromium) is not available on this server. "
                             "Install it with `uv run playwright install chromium` or set PDF_CHROMIUM_PATH.") from err
    finally:
        path.unlink(missing_ok=True)


# shortcut: per process; each render starts a Chromium of 300+ MB, so with several workers give the server that much for each.
_one_render = threading.Lock()
_queue = threading.BoundedSemaphore(8)  # a waiting download holds one of the 40 request threads; running exams need the rest


def document(db: Session, s: ExamSession, kind: str) -> Document:
    """Render once after submission, then serve the persisted (encrypted-at-rest) copy."""
    if s.status != "submitted":
        raise executor.ActionError("PDFs are generated after the exam is submitted.")
    d = db.get(Document, (s.id, kind))
    if d is None:
        db.commit()  # gives the database connection back while waiting, for the same reason
        if not _queue.acquire(blocking=False):
            raise executor.ActionError("Other PDFs are being made right now. Please try again in a minute.", 429)
        try:
            with _one_render:
                d = db.get(Document, (s.id, kind)) or _make(db, s, kind)
        finally:
            _queue.release()
    return d


def _make(db: Session, s: ExamSession, kind: str) -> Document:
    body = answer_script_html(db, s) if kind == "answer-script" else certificate_html(db, s)
    pdf = render(body, f"{KINDS[kind]} - {s.candidate_name}")
    d = Document(session_id=s.id, kind=kind, sha256=ledger.sha256_hex(pdf), content=base64.b64encode(pdf).decode())
    db.add(d)
    try:
        db.commit()
    except IntegrityError:  # another server process stored its copy first; serve that one so both match
        db.rollback()
        d = db.get(Document, (s.id, kind))
    return d
