import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .crypto import EncryptedText
from .db import Base


def now() -> datetime:
    return datetime.now(UTC)


class ExamSession(Base):
    __tablename__ = "exam_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    candidate_name: Mapped[str] = mapped_column(String(120))
    udid: Mapped[str | None] = mapped_column(String(40))
    udid_simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    exam_id: Mapped[str] = mapped_column(String(64))
    subject: Mapped[str] = mapped_column(String(160))
    language: Mapped[str] = mapped_column(String(16))  # en | hi | kn | hinglish
    duration_minutes: Mapped[int] = mapped_column(Integer)
    compensatory_minutes_per_hour: Mapped[int] = mapped_column(Integer)
    total_minutes: Mapped[int] = mapped_column(Integer)
    settings: Mapped[dict] = mapped_column(JSON)  # accessibility + TTS + shortcuts
    # setup -> frozen (dictionary approved) -> in_progress -> submitted
    status: Mapped[str] = mapped_column(String(16), default="setup")
    dictionary: Mapped[list | None] = mapped_column(JSON)
    dictionary_hash: Mapped[str | None] = mapped_column(String(64))
    dictionary_frozen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    final_root_hash: Mapped[str | None] = mapped_column(String(64))
    final_signature: Mapped[str | None] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Answer(Base):
    __tablename__ = "answers"
    __table_args__ = (UniqueConstraint("session_id", "question_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id"), index=True)
    question_id: Mapped[str] = mapped_column(String(16))
    # essay: prose; math: one spoken-math source line per row (LaTeX is derived); code: compiled Python text
    content: Mapped[str] = mapped_column(EncryptedText, default="")
    scratchpad: Mapped[str] = mapped_column(EncryptedText, default="")  # private; redacted for invigilators
    marked_for_review: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class AuditEntry(Base):
    """Append-only. Rows are never updated or deleted by application code."""

    __tablename__ = "audit_entries"
    __table_args__ = (UniqueConstraint("session_id", "seq"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    event_type: Mapped[str] = mapped_column(String(48))
    payload: Mapped[dict] = mapped_column(JSON)  # {"enc": AES-GCM ciphertext}; the hash covers this stored form
    timestamp: Mapped[str] = mapped_column(String(40))  # ISO-8601 string, hashed verbatim
    prev_hash: Mapped[str] = mapped_column(String(64))
    entry_hash: Mapped[str] = mapped_column(String(64))
    signature: Mapped[str] = mapped_column(String(128))  # base64 Ed25519 over entry_hash


class AuthSession(Base):
    """Server-side login sessions. Only a SHA-256 of the cookie token is stored."""

    __tablename__ = "auth_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    role: Mapped[str] = mapped_column(String(16))  # student | invigilator
    exam_session_id: Mapped[str | None] = mapped_column(String(36), index=True)  # students only
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Document(Base):
    """Generated PDFs, persisted once after submission; bytes are AES-GCM encrypted at rest (base64 inside)."""

    __tablename__ = "documents"

    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), primary_key=True)  # answer-script | audit-certificate
    sha256: Mapped[str] = mapped_column(String(64))
    content: Mapped[str] = mapped_column(EncryptedText)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
