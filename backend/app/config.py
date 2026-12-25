import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR.parent / ".env", extra="ignore")

    database_url: str = ""  # empty -> SQLite fallback
    sqlite_path: Path = BACKEND_DIR / "assist_zero.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # base64 of the 32-byte raw Ed25519 private key; empty -> generated into key_dir on first run
    audit_signing_key: str = ""
    key_dir: Path = BACKEND_DIR / ".keys"
    # base64 of a 32-byte AES-256-GCM key for field-level encryption at rest; empty -> generated into key_dir
    audit_encryption_key: str = ""

    # Claude zero-assist intent router (backend only). Empty key -> deterministic offline rules only.
    anthropic_api_key: str = ""
    claude_model: str = "claude-opus-5-5"
    claude_timeout_s: float = 8.0

    # Headless Chromium for PDFs. Empty -> Playwright's own browser (`uv run playwright install chromium`).
    pdf_chromium_path: str = ""

    # Auth cookies: Secure by default (browsers accept Secure cookies on http://localhost; Safari does not).
    cookie_secure: bool = True
    invigilator_session_hours: float = 8.0
    invigilator_idle_minutes: float = 30.0
    student_session_hours: float = 12.0

    # scrypt hashes produced by `python -m app.security hash <passcode>`; empty -> random dev passcode logged once.
    # Two passcodes, because the approval one is typed on the candidate's screen, where the candidate can read it:
    invigilator_passcode_hash: str = ""  # opens the dashboard
    approval_passcode_hash: str = ""  # approves a word list and exam time, and opens nothing else
    # Proxies in front of the backend that append to X-Forwarded-For. 0: count passcode failures per direct peer
    # address. Behind a proxy that peer is the proxy, so without this every user shares one failure counter.
    # Render sets RENDER=true and its load balancer appends the client address it saw, so 1 there. Too low only
    # groups clients together; too high would let a client fake its address, so 1 is the safe floor.
    trusted_proxy_hops: int = 1 if os.environ.get("RENDER") else 0

    # Wispr Flow real-time transcription (org API key stays server-side; browsers only get short-lived client JWTs)
    wispr_api_key: str = ""
    wispr_api_base: str = "https://platform-api.wisprflow.ai/api/v1/dash"
    wispr_ws_url: str = "wss://platform-api.wisprflow.ai/api/v1/dash/client_ws"
    wispr_token_ttl_s: int = 900

    # OAuth access token for the Wispr Flow MCP connector (obtained through an MCP OAuth client, never a static API key)
    wispr_mcp_url: str = "https://api.wisprflow.ai/connect/mcp"
    wispr_mcp_oauth_token: str = ""

    @property
    def effective_database_url(self) -> str:
        return self.database_url or f"sqlite:///{self.sqlite_path}"


settings = Settings()
