"""Speech provider configuration and server-side Wispr Flow client-token minting.

Verified against api-docs.wisprflow.ai (generate_access_token, client_side_auth_basics, websocket_api):
POST {base}/generate_access_token with `Authorization: Bearer <org key>` and {client_id, duration_secs, metadata}
returns {access_token, expires_in}. The browser then opens {ws_url}?client_key=Bearer%20<JWT>. Audio never
touches this server, and nothing here stores audio.
"""

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .api import session_or_404
from .config import settings
from .auth import require_student
from .db import get_db
from .security import Lockout

api = APIRouter(prefix="/api")
STUDENT = Depends(require_student)

# Wispr `language` is an ISO 639-1 list (length 1 forces the language). The docs show only "en"; hi/kn are sent
# as documented-format codes but their support is NOT confirmed by the public docs. Hinglish uses the English model.
WISPR_LANG = {"en": ["en"], "hinglish": ["en"], "hi": ["hi"], "kn": ["kn"]}
WEB_SPEECH_LANG = {"en": "en-IN", "hinglish": "en-IN", "hi": "hi-IN", "kn": "kn-IN"}
DISCLOSURE = ("Both speech providers process your voice on external servers: Wispr Flow (primary) or your browser's "
              "speech service (fallback, e.g. Google for Chrome). Assist Zero never records or stores audio; "
              "only the text transcript is kept.")

_transport: httpx.BaseTransport | None = None  # tests inject a mock transport
mint_limit = Lockout(max_failures=30, window_s=600)  # at most 30 Wispr tokens per session per 10 minutes


def _check(s) -> None:
    if s.status not in ("frozen", "in_progress"):
        raise HTTPException(409, "Voice input becomes available after the dictionary is frozen." if s.status == "setup"
                            else "This exam has been submitted.")


@api.get("/sessions/{sid}/speech/config", dependencies=[STUDENT])
def speech_config(sid: str, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    return {"wispr": "CONFIGURED" if settings.wispr_api_key else "NOT_CONFIGURED",
            "wispr_language": WISPR_LANG[s.language], "web_speech_lang": WEB_SPEECH_LANG[s.language],
            "language_note": None if s.language in ("en", "hinglish") else
            "Wispr Flow's public docs do not confirm this language; if it is rejected the browser fallback is used.",
            "disclosure": DISCLOSURE}


@api.post("/sessions/{sid}/speech/token", dependencies=[STUDENT])
def mint_token(sid: str, db: Session = Depends(get_db)):
    s = session_or_404(db, sid)
    _check(s)
    if mint_limit.locked_for(sid):
        raise HTTPException(429, "Too many voice connection requests. Please wait a moment.")
    if not settings.wispr_api_key:
        raise HTTPException(503, "Wispr Flow is not configured on this server (WISPR_API_KEY missing).")
    try:
        with httpx.Client(timeout=8, transport=_transport) as c:
            r = c.post(f"{settings.wispr_api_base}/generate_access_token",
                       headers={"Authorization": f"Bearer {settings.wispr_api_key}"},
                       json={"client_id": s.id, "duration_secs": settings.wispr_token_ttl_s,
                             "metadata": {"app": "assist-zero"}})
    except httpx.HTTPError as e:
        raise HTTPException(502, "Wispr Flow is unreachable. Switching to the browser speech fallback.") from e
    if r.status_code == 401:
        raise HTTPException(502, "Wispr Flow rejected the server's API key.")
    if r.status_code != 200 or "access_token" not in r.json():
        raise HTTPException(502, f"Wispr Flow token request failed (HTTP {r.status_code}).")
    mint_limit.fail(sid)  # counts successful mints
    body = r.json()
    terms = [t["term"] for t in (s.dictionary or [])]
    return {"access_token": body["access_token"], "expires_in": body.get("expires_in", settings.wispr_token_ttl_s),
            "websocket_url": settings.wispr_ws_url, "language": WISPR_LANG[s.language],
            # Only the invigilator-frozen dictionary is injected as recognition context.
            "dictionary_context": terms}
