import io
import unicodedata

from pypdf import PdfReader

from tests.conftest import make_started
from tests.test_auth import invigilator


def fonts(reader: PdfReader) -> set[str]:
    """BaseFont names from page resources, recursing into form XObjects (where Chromium places text)."""
    out, seen = set(), set()

    def walk(res):
        res = res.get_object() if res is not None else {}
        for f in (res.get("/Font") or {}).values():
            out.add(str(f.get_object().get("/BaseFont")))
        for x in (res.get("/XObject") or {}).values():
            x = x.get_object()
            if id(x) not in seen and x.get("/Resources") is not None:
                seen.add(id(x))
                walk(x["/Resources"])

    for page in reader.pages:
        walk(page.get("/Resources"))
    return out


def test_pdfs_after_submission_with_indic_text_math_and_code(client):
    sid = make_started(client)
    say = lambda mode, q, t: client.post(f"/api/sessions/{sid}/{mode}", json={"question_id": q, "transcript": t})
    client.put(f"/api/sessions/{sid}/answers/Q1", json={"content": "गतिरोध के लिए परस्पर बहिष्करण आवश्यक है। ಸಂಪನ್ಮೂಲ ಹಂಚಿಕೆ. <script>alert(1)</script>"})
    say("dictate", "Q2", "T of n equals 2 T of n over 2 plus n")
    say("dictate", "Q3", "def f open paren x close paren colon new line indent return x")
    say("command", "Q1", "What is the answer to Question 1?")
    assert client.get(f"/api/sessions/{sid}/documents/answer-script.pdf").status_code == 409  # not before submission
    client.post(f"/api/sessions/{sid}/submit")

    r = client.get(f"/api/sessions/{sid}/documents/answer-script.pdf")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and r.content[:5] == b"%PDF-"
    reader = PdfReader(io.BytesIO(r.content))
    text = "".join(p.extract_text() for p in reader.pages)
    root = client.get(f"/api/sessions/{sid}/state").json()["final_root_hash"]
    assert "Official Answer Script" in text and root[:32] in text.replace("\n", "")
    assert "<script>" in text  # candidate text printed literally, never executed as markup
    names = " ".join(fonts(reader))
    assert "NotoSansKannada" in names and "KaTeX_Main" in names and "NotoSansMono" in names and "NotoSans-Regular" in names
    # Chromium embeds the Devanagari face as Type 3 glyphs (unnamed); shaping is checked through extractable text.
    assert "परस्पर" in text and "ಹಂಚಿಕೆ" in text

    again = client.get(f"/api/sessions/{sid}/documents/answer-script.pdf")
    assert again.headers["x-content-sha256"] == r.headers["x-content-sha256"]  # persisted copy, not re-rendered

    cert = invigilator().get(f"/api/invigilator/sessions/{sid}/documents/audit-certificate.pdf")
    assert cert.status_code == 200
    ctext = unicodedata.normalize("NFKC", "".join(p.extract_text() for p in PdfReader(io.BytesIO(cert.content)).pages))
    assert "Invigilator Audit Certificate" in ctext and "CHAIN VERIFIED" in ctext and "verify_audit.py" in ctext
    assert "not findings of misconduct" in ctext and "What is the answer" not in ctext  # neutral, no transcript
    assert client.get(f"/api/sessions/{sid}/documents/nope.pdf").status_code == 404


def test_simultaneous_downloads_serve_one_stored_copy(client, monkeypatch):
    """Regression: two downloads at once both rendered, and the second insert crashed with HTTP 500."""
    import base64

    from app import pdf
    from app.db import SessionLocal
    from app.models import Document

    sid = make_started(client)
    client.post(f"/api/sessions/{sid}/submit")

    def racing_render(body, title):  # the other request finishes rendering first and stores its copy
        with SessionLocal() as db:
            db.add(Document(session_id=sid, kind="answer-script", sha256="0" * 64, content=base64.b64encode(b"%PDF-first").decode()))
            db.commit()
        return b"%PDF-second"

    monkeypatch.setattr(pdf, "render", racing_render)
    r = client.get(f"/api/sessions/{sid}/documents/answer-script.pdf")
    assert r.status_code == 200 and r.content == b"%PDF-first"
