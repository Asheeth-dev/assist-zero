import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import crypto, ledger, models  # noqa: F401  (models registers tables on Base)
from .api import router
from .exam_api import api as exam_router
from .speech import api as speech_router
from .invigilator import api as invigilator_router
from .config import settings
from .db import Base, engine
from .security import invigilator_hash

logging.basicConfig(level=logging.INFO)


def require_fixed_keys() -> None:
    """An external database outlives this machine's generated keys: after a restart its answers could not be decrypted."""
    if not settings.database_url or settings.database_url.startswith("sqlite"):
        return
    missing = [k for k in ("AUDIT_ENCRYPTION_KEY", "AUDIT_SIGNING_KEY") if not getattr(settings, k.lower())]
    if missing:
        raise RuntimeError(f"DATABASE_URL is set, so {' and '.join(missing)} must be set too. Without fixed keys, stored "
                           "answers become unreadable after a restart. See .env.example for how to generate them.")


@asynccontextmanager
async def lifespan(_: FastAPI):
    require_fixed_keys()
    Base.metadata.create_all(engine)  # auto-init (SQLite fallback or fresh Postgres); Alembic for upgrades
    ledger.signing_key()
    crypto.encrypt("startup-check")  # loads or creates the field-encryption key
    invigilator_hash()
    yield


app = FastAPI(title="Assist Zero API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
app.include_router(router)
app.include_router(exam_router)
app.include_router(speech_router)
app.include_router(invigilator_router)
