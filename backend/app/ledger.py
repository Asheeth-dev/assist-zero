"""Tamper-evident audit chain.

Each entry: payload is AES-256-GCM encrypted at rest ({"enc": ...}); the SHA-256 hash covers the canonical JSON of
(session_id, seq, event_type, stored payload, timestamp, prev_hash), chained from a per-session genesis hash, and the
hash is Ed25519-signed. Hashing the stored (encrypted) form lets anyone verify the chain with only the public key.
verify_audit.py at the repo root re-implements verify() with no app imports; tests keep the two in step.
"""

import base64
import hashlib
import json
import logging
from datetime import UTC, datetime
from functools import cache

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import crypto
from .config import settings
from .models import AuditEntry

log = logging.getLogger("assist_zero.ledger")
POLICY_EVENTS = {"POLICY_TRIGGER"}


def canonical_json(obj: object) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def genesis_hash(session_id: str) -> str:
    return sha256_hex(f"assist-zero/genesis/v1|{session_id}".encode())


def entry_hash(session_id: str, seq: int, event_type: str, payload: dict, timestamp: str, prev_hash: str) -> str:
    return sha256_hex(canonical_json({
        "session_id": session_id, "seq": seq, "event_type": event_type,
        "payload": payload, "timestamp": timestamp, "prev_hash": prev_hash,
    }))


def root_message(session_id: str, root_hash: str) -> bytes:
    return f"assist-zero/final-root/v1|{session_id}|{root_hash}".encode()


@cache
def signing_key() -> Ed25519PrivateKey:
    if settings.audit_signing_key:
        return Ed25519PrivateKey.from_private_bytes(base64.b64decode(settings.audit_signing_key))
    path = settings.key_dir / "audit_ed25519.key"
    if path.exists():
        return Ed25519PrivateKey.from_private_bytes(path.read_bytes())
    key = Ed25519PrivateKey.generate()
    settings.key_dir.mkdir(parents=True, exist_ok=True)
    path.write_bytes(key.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption()))
    path.chmod(0o600)
    log.warning("AUDIT_SIGNING_KEY not set: generated a dev Ed25519 key at %s", path)
    return key


def public_key_b64() -> str:
    return base64.b64encode(signing_key().public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode()


def sign(data: bytes) -> str:
    return base64.b64encode(signing_key().sign(data)).decode()


def _aad(session_id: str, seq: int) -> str:
    return f"{session_id}|{seq}"  # binds ciphertext to its slot: moving it to another entry fails decryption


def decrypt_payload(e: AuditEntry) -> dict:
    if set(e.payload) == {"enc"}:
        return json.loads(crypto.decrypt(e.payload["enc"], _aad(e.session_id, e.seq)))
    return e.payload  # Phase-1 plaintext entries


def entries(db: Session, session_id: str) -> list[AuditEntry]:
    return list(db.scalars(select(AuditEntry).where(AuditEntry.session_id == session_id).order_by(AuditEntry.seq)))


def append(db: Session, session_id: str, event_type: str, payload: dict) -> AuditEntry:
    """Append one entry. Caller commits; the (session_id, seq) unique constraint rejects concurrent forks."""
    last = db.scalars(
        select(AuditEntry).where(AuditEntry.session_id == session_id).order_by(AuditEntry.seq.desc()).limit(1)
    ).first()
    seq = last.seq + 1 if last else 1
    prev = last.entry_hash if last else genesis_hash(session_id)
    ts = datetime.now(UTC).isoformat()
    stored = {"enc": crypto.encrypt(json.dumps(payload, ensure_ascii=False), _aad(session_id, seq))}
    h = entry_hash(session_id, seq, event_type, stored, ts, prev)
    entry = AuditEntry(session_id=session_id, seq=seq, event_type=event_type, payload=stored,
                       timestamp=ts, prev_hash=prev, entry_hash=h, signature=sign(h.encode()))
    db.add(entry)
    db.flush()
    return entry


def verify(session_id: str, rows: list[dict], public_key_b64: str, final_root: dict | None = None,
           after: tuple[int, str] | None = None) -> dict:
    """rows: dicts with seq,event_type,payload(stored form),timestamp,prev_hash,entry_hash,signature.
    after: (seq, entry_hash) of an entry already verified; rows then continue the chain from it."""
    pub = Ed25519PublicKey.from_public_bytes(base64.b64decode(public_key_b64))
    seq0, prev = after or (0, genesis_hash(session_id))
    errors = []
    for i, r in enumerate(rows, start=seq0 + 1):
        if r["seq"] != i:
            errors.append({"seq": r["seq"], "reason": f"sequence gap: expected {i}"})
        if r["prev_hash"] != prev:
            errors.append({"seq": r["seq"], "reason": "previous-hash link broken"})
        if entry_hash(session_id, r["seq"], r["event_type"], r["payload"], r["timestamp"], r["prev_hash"]) != r["entry_hash"]:
            errors.append({"seq": r["seq"], "reason": "content does not match its hash (modified)"})
        try:
            pub.verify(base64.b64decode(r["signature"]), r["entry_hash"].encode())
        except (InvalidSignature, ValueError):
            errors.append({"seq": r["seq"], "reason": "Ed25519 signature invalid"})
        prev = r["entry_hash"]
    if final_root:
        if final_root["root_hash"] != prev:
            errors.append({"seq": None, "reason": "final root hash does not match the last entry"})
        try:
            pub.verify(base64.b64decode(final_root["signature"]), root_message(session_id, final_root["root_hash"]))
        except (InvalidSignature, ValueError):
            errors.append({"seq": None, "reason": "final root signature invalid"})
    return {"valid": not errors and bool(rows or after), "entries_checked": len(rows),
            "root_hash": prev if rows or after else None, "errors": errors}


def row_dict(e: AuditEntry) -> dict:
    return {k: getattr(e, k) for k in ("seq", "event_type", "payload", "timestamp", "prev_hash", "entry_hash", "signature")}
