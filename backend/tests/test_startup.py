import base64
import os

import pytest

from app import main
from app.config import settings

KEY = base64.b64encode(os.urandom(32)).decode()


@pytest.mark.parametrize("url, enc, sig, missing", [
    ("postgresql+psycopg://u:p@h/db", "", "", ["AUDIT_ENCRYPTION_KEY", "AUDIT_SIGNING_KEY"]),
    ("postgresql+psycopg://u:p@h/db", KEY, "", ["AUDIT_SIGNING_KEY"]),
    ("postgresql+psycopg://u:p@h/db", "", KEY, ["AUDIT_ENCRYPTION_KEY"]),
    ("postgresql+psycopg://u:p@h/db", KEY, KEY, []),
    ("sqlite:////tmp/x.db", "", "", []),
    ("", "", "", []),
])
def test_external_database_needs_fixed_keys(monkeypatch, url, enc, sig, missing):
    """Generated keys vanish with the container; the database would outlive them and become unreadable."""
    monkeypatch.setattr(settings, "database_url", url)
    monkeypatch.setattr(settings, "audit_encryption_key", enc)
    monkeypatch.setattr(settings, "audit_signing_key", sig)
    if not missing:
        main.require_fixed_keys()
        return
    with pytest.raises(RuntimeError) as e:
        main.require_fixed_keys()
    assert [k for k in ("AUDIT_ENCRYPTION_KEY", "AUDIT_SIGNING_KEY") if k in str(e.value)] == missing
    assert "u:p@h" not in str(e.value)  # never print database credentials


def test_server_refuses_to_start_without_fixed_keys(monkeypatch):
    from fastapi.testclient import TestClient
    monkeypatch.setattr(settings, "database_url", "postgresql+psycopg://u:p@h/db")
    with pytest.raises(RuntimeError, match="AUDIT_ENCRYPTION_KEY"):
        with TestClient(main.app):
            pass


def test_server_refuses_one_passcode_for_both_jobs(monkeypatch):
    """The same hash in both settings would let the passcode typed on a candidate's screen open the dashboard again."""
    from fastapi.testclient import TestClient
    monkeypatch.setattr(settings, "approval_passcode_hash", settings.invigilator_passcode_hash)
    with pytest.raises(RuntimeError, match="APPROVAL_PASSCODE_HASH"):
        with TestClient(main.app):
            pass
