"""Invigilator dashboard API. Read-only over exam data, except submitting an exam whose time is over; requires the
invigilator cookie on every route except login. Private scratchpad contents (and the commands that dictated them) are
always redacted."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import executor, ledger, router
from .auth import INV_COOKIE, client_key, issue, login_lockout, require_invigilator, revoke
from .config import settings
from .db import get_db
from .models import Answer, AuditEntry, ExamSession
from .security import check_passcode, passcode_hash

api = APIRouter(prefix="/api/invigilator")
INV = Depends(require_invigilator)
REDACTED = "[redacted: private scratchpad]"


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    passcode: str = Field(min_length=1, max_length=128)


@api.post("/login")
def login(body: Login, request: Request, response: Response, db: Session = Depends(get_db)):
    key = client_key(request)
    if wait := login_lockout.locked_for(key):
        raise HTTPException(429, f"Too many incorrect passcodes. Try again in {wait // 60 + 1} minutes.")
    if not check_passcode(body.passcode, passcode_hash("invigilator")):
        login_lockout.fail(key)
        raise HTTPException(401, "Incorrect invigilator passcode.")
    # The startup check compares salted hashes, which differ even for the same word. Only here is the word itself known.
    if check_passcode(body.passcode, passcode_hash("approval")):
        raise HTTPException(403, "This passcode also approves exams, so candidates may have seen it and it cannot open the "
                                 "dashboard. Set a new INVIGILATOR_PASSCODE_HASH on the server.")
    login_lockout.reset(key)
    issue(db, response, "invigilator", settings.invigilator_session_hours)
    db.commit()
    return {"ok": True, "idle_timeout_minutes": settings.invigilator_idle_minutes}


@api.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    revoke(db, request.cookies.get(INV_COOKIE))
    response.delete_cookie(INV_COOKIE, path="/api")
    return {"ok": True}


@api.get("/me", dependencies=[INV])
def me():
    return {"role": "invigilator"}


def redact(payload: dict) -> dict:
    p = dict(payload)
    if "scratchpad_text" in p:
        p["scratchpad_text"] = REDACTED
    t = p.get("transcript")
    # question_count 0: only the tool kind matters here, never the goto target
    if t and (p.get("mode") == "PROMOTE" or ((off := router.offline(t, 0)) and off[0] == "scratchpad_op" and off[1]["action"] == "add")):
        p["transcript"] = REDACTED
    if p.get("tool") == "scratchpad_op" and isinstance(p.get("args"), dict) and p["args"].get("text"):
        p["args"] = {**p["args"], "text": REDACTED}
    return p


# shortcut: per-process memo of each chain's last verified entry, so the 3-5 s polls verify only entries added since.
# A row altered after it was checked shows on "Verify chain integrity" (always from the start), not on polls.
_verified: dict[str, tuple[int, str]] = {}


def integrity(db: Session, s: ExamSession, full: bool = False) -> dict:
    after = None if full else _verified.get(s.id)
    rows = list(db.scalars(select(AuditEntry).where(AuditEntry.session_id == s.id, AuditEntry.seq > (after[0] if after else 0))
                           .order_by(AuditEntry.seq)))
    final = {"root_hash": s.final_root_hash, "signature": s.final_signature} if s.final_root_hash else None
    v = ledger.verify(s.id, [ledger.row_dict(e) for e in rows], ledger.public_key_b64(), final, after)
    if not v["valid"]:
        _verified.pop(s.id, None)  # polls recheck from the start until the chain verifies again
    elif rows:
        _verified[s.id] = (rows[-1].seq, rows[-1].entry_hash)
    of_session = AuditEntry.session_id == s.id
    triggers = db.scalar(select(func.count()).select_from(AuditEntry).where(of_session, AuditEntry.event_type.in_(ledger.POLICY_EVENTS)))
    last = db.scalar(select(AuditEntry.timestamp).where(of_session).order_by(AuditEntry.seq.desc()).limit(1))
    badge = "NOT_STARTED" if last is None else "CHAIN_INVALID" if not v["valid"] else "POLICY_TRIGGER" if triggers else "VERIFIED"
    return v | {"badge": badge, "policy_triggers": triggers, "finalised": final is not None, "last_activity": last}


def summary(db: Session, s: ExamSession) -> dict:
    answers = list(db.scalars(select(Answer).where(Answer.session_id == s.id)))
    return {"id": s.id, "candidate_name": s.candidate_name, "udid": s.udid, "udid_simulated": s.udid_simulated,
            "exam_id": s.exam_id, "language": s.language, "status": s.status, "total_minutes": s.total_minutes,
            "duration_minutes": s.duration_minutes, "compensatory_minutes_per_hour": s.compensatory_minutes_per_hour,
            "remaining_seconds": executor.remaining_seconds(s) if s.status == "in_progress" else None,
            "attempted": sum(bool(a.content.strip()) for a in answers),
            "flagged": sum(a.marked_for_review for a in answers), "question_count": len(executor.questions(s)),
            "dictionary_hash": s.dictionary_hash, "final_root_hash": s.final_root_hash,
            "created_at": s.created_at, "integrity": integrity(db, s)}


@api.get("/sessions", dependencies=[INV])
def sessions(db: Session = Depends(get_db)):
    rows = db.scalars(select(ExamSession).order_by(ExamSession.created_at.desc()).limit(100))
    return [summary(db, s) for s in rows]


@api.get("/sessions/{sid}", dependencies=[INV])
def session_detail(sid: str, after_seq: int = 0, db: Session = Depends(get_db)):
    s = db.get(ExamSession, sid)
    if not s:
        raise HTTPException(404, "Exam session not found.")
    out = summary(db, s)
    if s.status != "setup":
        out["questions"] = []
        for q in executor.questions(s):
            a = executor.answer(db, s.id, q["id"]) if s.status != "frozen" else None
            out["questions"].append({"id": q["id"], "number": q["number"], "type": q["type"], "marks": q["marks"],
                                     "content": a.content if a else "", "marked_for_review": bool(a and a.marked_for_review)})
        db.rollback()  # reading never creates rows on the invigilator path
    events = db.scalars(select(AuditEntry).where(AuditEntry.session_id == sid, AuditEntry.seq > after_seq)
                        .order_by(AuditEntry.seq).limit(500))
    out["events"] = [{"seq": e.seq, "event_type": e.event_type, "timestamp": e.timestamp, "entry_hash": e.entry_hash,
                      "payload": redact(ledger.decrypt_payload(e))} for e in events]
    out["event_count"] = db.scalar(select(func.count()).select_from(AuditEntry).where(AuditEntry.session_id == sid))
    out["server_time"] = datetime.now(UTC)
    return out


@api.post("/sessions/{sid}/verify", dependencies=[INV])
def verify(sid: str, db: Session = Depends(get_db)):
    s = db.get(ExamSession, sid)
    if not s:
        raise HTTPException(404, "Exam session not found.")
    return integrity(db, s, full=True) | {"public_key": ledger.public_key_b64(), "verified_at": datetime.now(UTC)}


@api.post("/sessions/{sid}/submit", dependencies=[INV])
def submit_for_candidate(sid: str, db: Session = Depends(get_db)):
    """Only the candidate's own browser holds their cookie. If it is gone after time-over, the invigilator finalises."""
    from .exam_api import run

    def finalise(db: Session, s: ExamSession) -> dict:
        if s.status == "in_progress" and not executor.time_over(s):
            raise executor.ActionError("The candidate still has time left, or their last words are still arriving. An exam can "
                                       "be submitted here 5 seconds after its time is over.")
        executor.submit(db, s, by="invigilator")
        return {"status": s.status, "final_root_hash": s.final_root_hash}

    return run(db, sid, finalise)


@api.get("/sessions/{sid}/documents/{kind}.pdf", dependencies=[INV])
def invigilator_pdf(sid: str, kind: str, db: Session = Depends(get_db)):
    from .exam_api import pdf_response

    s = db.get(ExamSession, sid)
    if not s:
        raise HTTPException(404, "Exam session not found.")
    return pdf_response(db, s, kind)
