import base64

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError as DBConflict
from sqlalchemy.orm import Session

from . import executor, ledger, pdf, router
from .api import exam_or_404, session_or_404
from .auth import require_student
from .db import get_db
from .executor import ActionError
from .integrity import MAX_TRANSCRIPT, IntegrityViolation

api = APIRouter(prefix="/api")
STUDENT = Depends(require_student)


class Utterance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(max_length=16)
    transcript: str = Field(max_length=MAX_TRANSCRIPT * 2)


class UiAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(max_length=16)
    tool: str = Field(max_length=40)
    args: dict


class Typed(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: str = Field(max_length=executor.MAX_ANSWER)


def run(db: Session, sid: str, fn, *args):
    """Serialise actions per session, commit atomically, and turn failures into spoken-friendly errors."""
    with executor.session_lock(sid):
        s = session_or_404(db, sid)
        try:
            out = fn(db, s, *args)
            db.commit()
            return out
        except ActionError as e:
            db.rollback()
            raise HTTPException(e.status, str(e)) from e
        except IntegrityViolation as e:
            db.rollback()
            raise HTTPException(422, str(e)) from e
        except DBConflict as e:
            db.rollback()
            raise HTTPException(409, "Another action was being recorded at the same moment. Please try again.") from e


def state(db: Session, s) -> dict:
    qs = executor.questions(s)
    return {"session_id": s.id, "status": s.status, "remaining_seconds": executor.remaining_seconds(s),
            "ends_at": s.ends_at, "server_time": executor.now(), "language": s.language,
            "answers": [executor.render(q, executor.answer(db, s.id, q["id"])) for q in qs],
            "final_root_hash": s.final_root_hash}


@api.post("/sessions/{sid}/start", dependencies=[STUDENT])
def start(sid: str, db: Session = Depends(get_db)):
    return run(db, sid, lambda db, s: (executor.start(db, s), state(db, s))[1])


@api.get("/sessions/{sid}/exam", dependencies=[STUDENT])
def exam_paper(sid: str, db: Session = Depends(get_db)):
    """Question paper for the console (setter-authored content only; no answers exist in it)."""
    s = session_or_404(db, sid)
    if s.status == "setup":
        raise HTTPException(409, "The exam paper is released after the dictionary is frozen.")
    e = exam_or_404(s.exam_id)
    return {k: e[k] for k in ("exam_id", "title", "subject", "questions")} | {
        "candidate_name": s.candidate_name, "settings": s.settings, "language": s.language,
        "total_minutes": s.total_minutes}


@api.get("/sessions/{sid}/state", dependencies=[STUDENT])
def get_state(sid: str, db: Session = Depends(get_db)):
    return state(db, session_or_404(db, sid))


@api.post("/sessions/{sid}/dictate", dependencies=[STUDENT])
def dictate(sid: str, body: Utterance, db: Session = Depends(get_db)):
    return run(db, sid, executor.dictate, body.question_id, body.transcript)


@api.post("/sessions/{sid}/command", dependencies=[STUDENT])
def command(sid: str, body: Utterance, db: Session = Depends(get_db)):
    return run(db, sid, executor.command, body.question_id, body.transcript)


@api.post("/sessions/{sid}/action", dependencies=[STUDENT])
def ui_action(sid: str, body: UiAction, db: Session = Depends(get_db)):
    return run(db, sid, executor.ui_action, body.question_id, body.tool, body.args)


@api.put("/sessions/{sid}/answers/{qid}", dependencies=[STUDENT])
def type_answer(sid: str, qid: str, body: Typed, db: Session = Depends(get_db)):
    return run(db, sid, executor.keyboard_save, qid, body.content)


@api.post("/sessions/{sid}/submit", dependencies=[STUDENT])
def submit(sid: str, db: Session = Depends(get_db)):
    return run(db, sid, lambda db, s: (executor.submit(db, s), {
        "status": s.status, "final_root_hash": s.final_root_hash, "final_signature": s.final_signature,
        "public_key": ledger.public_key_b64()})[1])


def _bundle(db: Session, s) -> dict:
    final = {"root_hash": s.final_root_hash, "signature": s.final_signature} if s.final_root_hash else None
    return {"format": "assist-zero-audit/v1", "session_id": s.id, "exam_id": s.exam_id,
            "public_key": ledger.public_key_b64(), "final_root": final,
            "entries": [ledger.row_dict(e) for e in ledger.entries(db, s.id)]}


@api.get("/sessions/{sid}/audit/verify", dependencies=[STUDENT])
def verify(sid: str, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    b = _bundle(db, s)
    result = ledger.verify(s.id, b["entries"], b["public_key"], b["final_root"])
    events = [e["event_type"] for e in b["entries"]]
    result |= {"status": "VERIFIED" if result["valid"] else "CHAIN_INVALID",
               "policy_triggers": sum(e in ledger.POLICY_EVENTS for e in events),
               "finalised": b["final_root"] is not None}
    return result


@api.get("/sessions/{sid}/audit/export", dependencies=[STUDENT])
def export(sid: str, db: Session = Depends(get_db)):
    """Self-contained bundle for verify_audit.py. Payloads stay encrypted: verification needs only the public key."""
    return _bundle(db, session_or_404(db, sid))


def pdf_response(db: Session, s, kind: str) -> Response:
    if kind not in pdf.KINDS:
        raise HTTPException(404, "Unknown document.")
    try:
        d = pdf.document(db, s, kind)
    except ActionError as e:
        raise HTTPException(e.status, str(e)) from e
    except pdf.PdfUnavailable as e:
        raise HTTPException(503, str(e)) from e
    name = f"assist-zero-{kind}-{s.id[:8]}.pdf"
    return Response(base64.b64decode(d.content), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "X-Content-SHA256": d.sha256})


@api.get("/sessions/{sid}/documents/{kind}.pdf", dependencies=[STUDENT])
def student_pdf(sid: str, kind: str, db: Session = Depends(get_db)):
    return pdf_response(db, session_or_404(db, sid), kind)


@api.get("/integrations/claude/status")
def claude_status():
    return router.status()
