import os
import tempfile

import pytest

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["KEY_DIR"] = f"{_tmp}/keys"
os.environ["WISPR_MCP_OAUTH_TOKEN"] = ""

from app.config import settings  # noqa: E402
from app.security import hash_passcode  # noqa: E402

settings.invigilator_passcode_hash = hash_passcode("letmein")  # dashboard
settings.approval_passcode_hash = hash_passcode("approve")  # typed on the candidate's screen
settings.cookie_secure = False  # TestClient talks plain http://testserver
if os.path.exists("/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"):  # preinstalled Chromium in this sandbox
    settings.pdf_chromium_path = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # runs the app's startup, which creates the tables; tests using the database need it
        yield c


@pytest.fixture
def sid(client):
    r = client.post("/api/sessions", json={"candidate_name": "Test Candidate", "exam_id": "GATE-CS-SAMPLE-2026"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def make_started(client, language="en"):
    sid = client.post("/api/sessions", json={"candidate_name": "Flow", "exam_id": "GATE-CS-SAMPLE-2026",
                                             "language": language}).json()["id"]
    r = client.post(f"/api/sessions/{sid}/dictionary/freeze",
                    json={"terms": [{"term": "heap", "source": "syllabus"}], "invigilator_passcode": "approve"})
    assert r.status_code == 200, r.text
    r = client.post(f"/api/sessions/{sid}/start")
    assert r.status_code == 200, r.text
    return sid


@pytest.fixture
def started(client):
    return make_started(client)
