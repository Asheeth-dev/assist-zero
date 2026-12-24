"""Session auth with strict role isolation.

Students: an HttpOnly cookie `az_stu_<exam-session-id>` issued when the session is created; it unlocks only that
exam session's routes. Invigilators: `az_inv` cookie issued by passcode login (scrypt, rate-limited per client),
with absolute expiry and idle timeout. Cookies are HttpOnly + SameSite=Strict (+ Secure); the database keeps only
SHA-256 hashes of tokens. Neither role's cookie is accepted on the other role's routes.
"""

import hashlib
import logging
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import AuthSession
from .security import Lockout

INV_COOKIE = "az_inv"
login_lockout = Lockout(max_failures=5, window_s=900)
approval_lockout = Lockout(max_failures=5, window_s=900)  # not shared: a right approval must not clear wrong dashboard guesses
log = logging.getLogger("assist_zero.auth")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def student_cookie(sid: str) -> str:
    return f"az_stu_{sid}"


def issue(db: Session, response: Response, role: str, hours: float, sid: str | None = None) -> None:
    token = secrets.token_urlsafe(32)
    db.add(AuthSession(token_hash=_hash(token), role=role, exam_session_id=sid,
                       expires_at=datetime.now(UTC) + timedelta(hours=hours)))
    response.set_cookie(student_cookie(sid) if role == "student" else INV_COOKIE, token, max_age=int(hours * 3600),
                        httponly=True, samesite="strict", secure=settings.cookie_secure, path="/api")


def _lookup(db: Session, token: str | None, role: str) -> AuthSession | None:
    if not token:
        return None
    a = db.get(AuthSession, _hash(token))
    now = datetime.now(UTC)
    if a is None or a.role != role or _aware(a.expires_at) <= now:
        return None
    if role == "invigilator":
        if now - _aware(a.last_seen) > timedelta(minutes=settings.invigilator_idle_minutes):
            return None
        a.last_seen = now
        db.commit()
    return a


def require_student(sid: str, request: Request, db: Session = Depends(get_db)) -> None:
    a = _lookup(db, request.cookies.get(student_cookie(sid)), "student")
    if a is None or a.exam_session_id != sid:
        raise HTTPException(401, "This browser is not signed in to this exam session.")


def require_invigilator(request: Request, db: Session = Depends(get_db)) -> AuthSession:
    a = _lookup(db, request.cookies.get(INV_COOKIE), "invigilator")
    if a is None:
        raise HTTPException(401, "Invigilator sign-in required (the session may have expired).")
    return a


def client_key(request: Request) -> str:
    # The client is the address the outermost trusted proxy saw: entries further left were sent by the client itself.
    hops = [h.strip() for h in request.headers.get("x-forwarded-for", "").split(",") if h.strip()]
    n = settings.trusted_proxy_hops
    log.info("Passcode attempt: X-Forwarded-For %s, TRUSTED_PROXY_HOPS=%d", hops or "absent", n)  # to pick the setting
    if n and len(hops) >= n:
        return f"login:{hops[-n]}"
    return f"login:{request.client.host if request.client else 'unknown'}"


def revoke(db: Session, token: str | None) -> None:
    if token and (a := db.get(AuthSession, _hash(token))):
        db.delete(a)
        db.commit()
