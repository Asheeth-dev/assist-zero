"""MOCK Wispr Flow server for local/E2E testing only. NOT the real service.

Implements the documented surface: POST /api/v1/dash/generate_access_token and the client WebSocket
/api/v1/dash/client_ws?client_key=Bearer <JWT>. It validates what the browser sends (auth first, 1-second
16 kHz int16 packets, positions counting packets, commit total) and replies with a labelled mock transcript.

    uv run uvicorn tests.mock_wispr:app --port 8765
"""

import base64
import json
import os

from fastapi import FastAPI, Request, WebSocket

app = FastAPI(title="MOCK Wispr Flow")
LOG = os.environ.get("MOCK_WISPR_LOG", "")
SCRIPT = os.environ.get("MOCK_WISPR_SCRIPT", "")  # file whose text is returned as the next transcript (E2E)
TOKEN = "mock-client-jwt"


@app.post("/api/v1/dash/generate_access_token")
async def token(req: Request):
    body = await req.json()
    assert req.headers["authorization"].startswith("Bearer ") and body["client_id"] and body["duration_secs"] > 0
    return {"access_token": TOKEN, "expires_in": body["duration_secs"]}


@app.websocket("/api/v1/dash/client_ws")
async def ws(sock: WebSocket):
    if sock.query_params.get("client_key") != f"Bearer {TOKEN}":
        await sock.close(code=4401)
        return
    await sock.accept()
    auth = json.loads(await sock.receive_text())
    problems, sizes, positions = [], [], []
    if auth.get("type") != "auth":
        problems.append("first message was not auth")
    await sock.send_json({"status": "auth"})
    while True:
        m = json.loads(await sock.receive_text())
        if m["type"] == "append":
            ap = m["audio_packets"]
            positions.append(m["position"])
            for p in ap["packets"]:
                sizes.append(len(base64.b64decode(p)))
            if ap["packet_duration"] != 1 or ap["byte_encoding"] != "base64":
                problems.append("unexpected packet metadata")
        elif m["type"] == "commit":
            if m["total_packets"] != len(sizes):
                problems.append("commit total_packets mismatch")
            if positions != list(range(len(positions))):
                problems.append("positions are not sequential packet indexes")
            if any(s != 32000 for s in sizes):
                problems.append("a packet was not exactly 1 s of 16 kHz int16")
            report = {"auth": auth, "packets": len(sizes), "sizes": sorted(set(sizes)), "problems": problems}
            if LOG:
                with open(LOG, "w") as f:
                    json.dump(report, f)
            await sock.send_json({"status": "info", "message": {"event": "commit_received"}})
            text = f"MOCK transcript {len(sizes)} packets {'ok' if not problems else 'INVALID'}"
            if SCRIPT and os.path.exists(SCRIPT) and not problems:
                with open(SCRIPT) as f:
                    text = f.read().strip()
            await sock.send_json({"status": "text", "final": True, "position": len(sizes), "body": {"text": text}})
            await sock.close()
            return
