"""Field-level encryption at rest: AES-256-GCM with a server-side key (AUDIT_ENCRYPTION_KEY or a generated dev key)."""

import base64
import logging
import os
from functools import cache

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

from .config import settings

log = logging.getLogger("assist_zero.crypto")
PREFIX = "aesgcm1:"


@cache
def _aead() -> AESGCM:
    if settings.audit_encryption_key:
        return AESGCM(base64.b64decode(settings.audit_encryption_key))
    path = settings.key_dir / "field_aes256.key"
    if not path.exists():
        settings.key_dir.mkdir(parents=True, exist_ok=True)
        path.write_bytes(AESGCM.generate_key(bit_length=256))
        path.chmod(0o600)
        log.warning("AUDIT_ENCRYPTION_KEY not set: generated a dev AES-256 key at %s", path)
    return AESGCM(path.read_bytes())


def encrypt(plaintext: str, aad: str = "") -> str:
    nonce = os.urandom(12)
    return PREFIX + base64.b64encode(nonce + _aead().encrypt(nonce, plaintext.encode(), aad.encode())).decode()


def decrypt(token: str, aad: str = "") -> str:
    if not token.startswith(PREFIX):
        return token  # legacy plaintext row
    raw = base64.b64decode(token[len(PREFIX):])
    return _aead().decrypt(raw[:12], raw[12:], aad.encode()).decode()


class EncryptedText(TypeDecorator):
    """Transparent encrypted column; ciphertext is all the database ever sees."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else encrypt(value)

    def process_result_value(self, value, dialect):
        return None if value is None else decrypt(value)
