"""Read-only, pre-exam adapter for the Wispr Flow remote MCP server (https://api.wisprflow.ai/connect/mcp).

Verified (claude.com/connectors/wispr-flow): the server exposes meeting, calendar, task and scratchpad-note tools.
It has NO dictionary/vocabulary tool, so the only glossary source is the invigilator's own Wispr scratchpad
notes, read via `search_scratchpad_notes`, from which single terms are extracted and then human-approved.
Argument names are not publicly documented, so they are read from the server's own `tools/list` inputSchema.

Auth is OAuth only (no static API key). Phase 1 does not run OAuth 2.1 DCR itself: an access token obtained
by an MCP OAuth client is supplied as WISPR_MCP_OAUTH_TOKEN. Without it the adapter reports NOT_CONNECTED
and the UI falls back to the pre-loaded syllabus list. This adapter is never used during the exam.
"""

import json
from typing import Any

import httpx

from .config import settings
from .dictionary import extract_terms

READ_TOOL = "search_scratchpad_notes"
PROTOCOL_VERSION = "2025-06-18"


class MCPError(Exception):
    pass


class WisprMCP:
    def __init__(self, url: str, token: str, transport: httpx.BaseTransport | None = None):
        self.url, self.session_id, self._id = url, None, 0
        self.http = httpx.Client(timeout=10, transport=transport, headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
        })

    def _rpc(self, method: str, params: dict | None = None, notify: bool = False) -> Any:
        msg: dict[str, Any] = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        if not notify:
            self._id += 1
            msg["id"] = self._id
        headers = {"Mcp-Session-Id": self.session_id} if self.session_id else {}
        try:
            r = self.http.post(self.url, content=json.dumps(msg), headers=headers)
        except httpx.HTTPError as e:
            raise MCPError(f"Wispr Flow MCP unreachable: {e.__class__.__name__}") from e
        if r.status_code in (401, 403):
            raise MCPError("Wispr Flow MCP rejected the OAuth token (expired or revoked). Reconnect the connector.")
        if r.status_code >= 400:
            raise MCPError(f"Wispr Flow MCP returned HTTP {r.status_code}")
        self.session_id = r.headers.get("mcp-session-id", self.session_id)
        if notify:
            return None
        body = r.text
        if r.headers.get("content-type", "").startswith("text/event-stream"):
            datas = [ln[5:].strip() for ln in body.splitlines() if ln.startswith("data:")]
            body = next((d for d in datas if f'"id":{self._id}' in d.replace(" ", "")), datas[-1] if datas else "{}")
        data = json.loads(body)
        if "error" in data:
            raise MCPError(f"Wispr Flow MCP error: {data['error'].get('message', 'unknown')}")
        return data.get("result", {})

    def connect(self) -> dict:
        info = self._rpc("initialize", {"protocolVersion": PROTOCOL_VERSION, "capabilities": {},
                                        "clientInfo": {"name": "assist-zero", "version": "0.1"}})
        self._rpc("notifications/initialized", notify=True)
        return info

    def glossary_terms(self, query: str) -> list[str]:
        self.connect()
        tools = {t["name"]: t for t in self._rpc("tools/list").get("tools", [])}
        if READ_TOOL not in tools:
            raise MCPError(f"Wispr Flow MCP does not expose {READ_TOOL}")
        props = tools[READ_TOOL].get("inputSchema", {}).get("properties", {})
        arg = next((k for k, v in props.items() if v.get("type") == "string"), None)
        if arg is None:
            raise MCPError(f"{READ_TOOL} has no string query argument")
        result = self._rpc("tools/call", {"name": READ_TOOL, "arguments": {arg: query}})
        text = "\n".join(c.get("text", "") for c in result.get("content", []) if c.get("type") == "text")
        return extract_terms("\n".join(_strings(text)))


def _strings(text: str) -> list[str]:
    """Tool results may be JSON; use its string leaves so keys and braces never become terms."""
    try:
        node = json.loads(text)
    except ValueError:
        return [text]
    out, stack = [], [node]
    while stack:
        n = stack.pop()
        if isinstance(n, str):
            out.append(n)
        elif isinstance(n, dict):
            stack.extend(n.values())
        elif isinstance(n, list):
            stack.extend(n)
    return out


def client(transport: httpx.BaseTransport | None = None) -> WisprMCP | None:
    if not settings.wispr_mcp_oauth_token:
        return None
    return WisprMCP(settings.wispr_mcp_url, settings.wispr_mcp_oauth_token, transport)
