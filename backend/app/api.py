import json
from collections import Counter
from datetime import UTC, datetime
from functools import cache

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from . import ledger, wispr_mcp
from .config import DATA_DIR, settings
from .auth import approval_lockout, client_key, issue, require_student
from .db import backend_name, get_db
from .dictionary import normalise, term_error
from .models import ExamSession
from .schemas import (AccessibilitySettings, AuditEntryOut, FreezeRequest, MCPImportRequest, SessionCreate,
                      SessionOut)
from .security import check_passcode, passcode_hash

router = APIRouter(prefix="/api")
STUDENT = Depends(require_student)


@cache
def exams() -> dict[str, dict]:
    data = json.loads((DATA_DIR / "gate_cs_sample.json").read_text(encoding="utf-8"))
    return {data["exam_id"]: data}


def exam_or_404(exam_id: str) -> dict:
    if exam_id not in exams():
        raise HTTPException(404, "Examination not found.")
    return exams()[exam_id]


def session_or_404(db: Session, sid: str) -> ExamSession:
    s = db.get(ExamSession, sid)
    if not s:
        raise HTTPException(404, "Exam session not found.")
    return s


@router.get("/health")
def health():
    return {"status": "ok", "database": backend_name(), "audit_public_key": ledger.public_key_b64()}


@router.get("/exams")
def list_exams():
    return [{k: e[k] for k in ("exam_id", "title", "subject", "duration_minutes")} | {"question_count": len(e["questions"])}
            for e in exams().values()]


@router.get("/profiles/simulated")
def simulated_profiles():
    return json.loads((DATA_DIR / "simulated_profiles.json").read_text(encoding="utf-8"))


@router.post("/sessions", response_model=SessionOut, status_code=201)
def create_session(body: SessionCreate, response: Response, db: Session = Depends(get_db)):
    exam = exam_or_404(body.exam_id)
    duration = body.duration_minutes or exam["duration_minutes"]
    extra = (duration * body.compensatory_minutes_per_hour + 30) // 60  # half up, as the setup screen shows it
    s = ExamSession(candidate_name=body.candidate_name, udid=body.udid or None, udid_simulated=body.udid_simulated,
                    exam_id=body.exam_id, subject=exam["subject"], language=body.language,
                    duration_minutes=duration, compensatory_minutes_per_hour=body.compensatory_minutes_per_hour,
                    total_minutes=duration + extra, settings=body.settings.model_dump())
    db.add(s)
    db.flush()
    issue(db, response, "student", settings.student_session_hours, s.id)  # this browser now owns the session
    db.commit()
    return s


@router.get("/sessions/{sid}", dependencies=[STUDENT], response_model=SessionOut)
def get_session(sid: str, db: Session = Depends(get_db)):
    return session_or_404(db, sid)


@router.put("/sessions/{sid}/settings", dependencies=[STUDENT], response_model=SessionOut)
def update_settings(sid: str, body: AccessibilitySettings, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    if s.status == "submitted":
        raise HTTPException(409, "This exam has been submitted; settings are locked.")
    s.settings = body.model_dump()
    db.commit()
    return s


@router.get("/sessions/{sid}/dictionary/candidates", dependencies=[STUDENT])
def dictionary_candidates(sid: str, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    return [{"term": t, "source": "syllabus"} for t in exam_or_404(s.exam_id)["syllabus_terms"]]


@router.get("/integrations/wispr-mcp/status")
def wispr_mcp_status():
    c = wispr_mcp.client()
    if c is None:
        return {"state": "NOT_CONNECTED", "detail": "Wispr Flow MCP OAuth is not connected. Using the pre-loaded syllabus list."}
    try:
        info = c.connect()
    except wispr_mcp.MCPError as e:
        return {"state": "ERROR", "detail": str(e)}
    return {"state": "CONNECTED", "detail": f"Connected to {info.get('serverInfo', {}).get('name', 'Wispr Flow MCP')} (read-only, pre-exam)."}


def require_approval(request: Request, passcode: str) -> None:
    """Invigilator approval typed on the candidate's screen, so it has its own passcode: the candidate's browser can read
    it, and it must not open the dashboard. Failures count per client, so a new exam session gives no fresh guesses."""
    key = client_key(request)
    if wait := approval_lockout.locked_for(key):
        raise HTTPException(429, f"Too many incorrect passcodes. Try again in {wait // 60 + 1} minutes.")
    if not check_passcode(passcode, passcode_hash("approval")):
        approval_lockout.fail(key)
        raise HTTPException(403, "Approval passcode is incorrect. It is a different one from the dashboard passcode.")
    approval_lockout.reset(key)


@router.post("/sessions/{sid}/dictionary/mcp-import", dependencies=[STUDENT])
def mcp_import(sid: str, body: MCPImportRequest, request: Request, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    if s.status != "setup":
        raise HTTPException(409, "The dictionary is frozen. Wispr Flow MCP is available before the exam only.")
    c = wispr_mcp.client()
    if c is None:
        raise HTTPException(409, "Wispr Flow MCP OAuth is not connected. Use the pre-loaded syllabus list.")
    require_approval(request, body.invigilator_passcode)  # the search reads the invigilator's own Wispr notes
    try:
        terms = c.glossary_terms(body.query)
    except wispr_mcp.MCPError as e:
        raise HTTPException(502, str(e)) from e
    return [{"term": t, "source": "wispr_mcp"} for t in terms]


@router.post("/sessions/{sid}/dictionary/freeze", dependencies=[STUDENT], response_model=SessionOut)
def freeze_dictionary(sid: str, body: FreezeRequest, request: Request, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    if s.status != "setup":
        raise HTTPException(409, "The dictionary is already frozen for this session.")
    require_approval(request, body.invigilator_passcode)

    terms, seen, rejected = [], set(), []
    for t in body.terms:
        if err := term_error(t.term):
            rejected.append(f"'{t.term[:40]}': {err}")
        elif (n := normalise(t.term)).lower() not in seen:
            seen.add(n.lower())
            terms.append({"term": n, "source": t.source})
    if rejected:
        raise HTTPException(422, "Rejected terms — " + "; ".join(rejected[:5]))

    digest = ledger.sha256_hex(ledger.canonical_json(terms))
    s.dictionary, s.dictionary_hash, s.status = terms, digest, "frozen"
    s.dictionary_frozen_at = datetime.now(UTC)
    ledger.append(db, sid, "DICTIONARY_FROZEN", {
        "exam_id": s.exam_id, "dictionary_hash": digest, "term_count": len(terms),
        "sources": dict(Counter(t["source"] for t in terms)), "terms": terms, "approved_by": "invigilator",
        # Entered on the candidate's own screen, so the approval covers it too.
        "duration_minutes": s.duration_minutes, "compensatory_minutes_per_hour": s.compensatory_minutes_per_hour,
        "total_minutes": s.total_minutes,
    })
    db.commit()
    return s


@router.get("/sessions/{sid}/audit", dependencies=[STUDENT], response_model=list[AuditEntryOut])
def audit_entries(sid: str, db: Session = Depends(get_db)):
    session_or_404(db, sid)
    return [AuditEntryOut.model_validate(ledger.row_dict(e) | {"payload": ledger.decrypt_payload(e)})
            for e in ledger.entries(db, sid)]
