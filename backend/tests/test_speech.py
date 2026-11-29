import json

import httpx

from app import speech
from app.config import settings


def test_speech_config_without_wispr(client, started):
    c = client.get(f"/api/sessions/{started}/speech/config").json()
    assert c["wispr"] == "NOT_CONFIGURED" and c["web_speech_lang"] == "en-IN" and "never records" in c["disclosure"]
    assert client.post(f"/api/sessions/{started}/speech/token").status_code == 503


def test_token_requires_frozen_dictionary(client, sid):
    assert client.post(f"/api/sessions/{sid}/speech/token").status_code == 409


def test_token_minting_mocked(client, started, monkeypatch):
    """MOCKED Wispr Flow token endpoint: the real platform-api.wisprflow.ai was not called."""
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"], seen["auth"], seen["body"] = str(req.url), req.headers["authorization"], json.loads(req.content)
        return httpx.Response(200, json={"access_token": "jwt.mock", "expires_in": 900})

    monkeypatch.setattr(settings, "wispr_api_key", "fl-secret")
    monkeypatch.setattr(speech, "_transport", httpx.MockTransport(handler))
    r = client.post(f"/api/sessions/{started}/speech/token").json()
    assert seen["url"] == "https://platform-api.wisprflow.ai/api/v1/dash/generate_access_token"
    assert seen["auth"] == "Bearer fl-secret" and seen["body"]["client_id"] == started
    assert r["access_token"] == "jwt.mock" and r["dictionary_context"] == ["heap"] and r["language"] == ["en"]
    assert "fl-secret" not in json.dumps(r)  # org key never reaches the browser


def test_token_minting_upstream_failure(client, started, monkeypatch):
    monkeypatch.setattr(settings, "wispr_api_key", "fl-secret")
    monkeypatch.setattr(speech, "_transport", httpx.MockTransport(lambda r: httpx.Response(401, json={})))
    r = client.post(f"/api/sessions/{started}/speech/token")
    assert r.status_code == 502 and "rejected" in r.json()["detail"]
