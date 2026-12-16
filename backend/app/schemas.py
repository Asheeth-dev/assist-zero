import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Language = Literal["en", "hi", "kn", "hinglish"]
TimeAlert = Literal["50%", "25%", "10m", "5m"]

_SHORTCUT = re.compile(r"^(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9])$")
# Combos owned by browsers/OS or NVDA/JAWS (Insert/CapsLock are never allowed: the grammar has no such keys).
RESERVED = {"Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Shift+W", "Ctrl+Shift+Q", "Ctrl+Shift+I", "Ctrl+Shift+J",
            "Ctrl+Shift+C", "Ctrl+Shift+R", "Ctrl+Shift+P", "Ctrl+Shift+B", "Ctrl+Shift+Delete",
            "Ctrl+Alt+N", "Ctrl+Alt+Delete", "Ctrl+Alt+T"}


class Shortcuts(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dictate: str = "Ctrl+Shift+D"
    command: str = "Ctrl+Shift+K"

    @field_validator("dictate", "command")
    @classmethod
    def valid_combo(cls, v: str) -> str:
        m = _SHORTCUT.match(v)
        if not m or not (m.group(1) or m.group(2)):
            raise ValueError("shortcut must be Ctrl and/or Alt (optionally Shift) plus one letter or digit")
        if v in RESERVED:
            raise ValueError(f"{v} is reserved by the browser, OS or screen reader")
        return v

    @model_validator(mode="after")
    def distinct(self):
        if self.dictate == self.command:
            raise ValueError("DICTATE and COMMAND shortcuts must differ")
        return self


class AccessibilitySettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tts_rate: float = Field(1.0, ge=1.0, le=2.0)
    font_size: Literal["standard", "large", "x-large"] = "large"
    zoom: int = Field(100, ge=100, le=200)
    contrast: Literal["dark", "high", "light"] = "dark"
    screen_reader_mode: bool = False
    shortcuts: Shortcuts = Shortcuts()
    time_alerts: list[TimeAlert] = ["50%", "25%", "10m", "5m"]


class SessionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    candidate_name: str = Field(min_length=1, max_length=120)
    udid: str | None = Field(None, max_length=40, pattern=r"^[A-Za-z0-9\-]*$")
    udid_simulated: bool = True
    exam_id: str = Field(max_length=64)
    language: Language = "en"
    duration_minutes: int | None = Field(None, ge=15, le=360)  # None -> exam default
    compensatory_minutes_per_hour: int = Field(20, ge=0, le=60)
    settings: AccessibilitySettings = AccessibilitySettings()


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    candidate_name: str
    udid: str | None
    udid_simulated: bool
    exam_id: str
    subject: str
    language: str
    duration_minutes: int
    compensatory_minutes_per_hour: int
    total_minutes: int
    settings: AccessibilitySettings
    status: str
    dictionary: list[dict] | None
    dictionary_hash: str | None
    dictionary_frozen_at: datetime | None
    created_at: datetime


class DictTerm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: str = Field(max_length=80)
    source: Literal["syllabus", "wispr_mcp", "invigilator"]


class FreezeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    terms: list[DictTerm] = Field(min_length=1, max_length=500)
    invigilator_passcode: str = Field(min_length=1, max_length=128)


class MCPImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field("glossary", min_length=1, max_length=80)
    invigilator_passcode: str = Field(min_length=1, max_length=128)


class AuditEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    seq: int
    event_type: str
    payload: dict
    timestamp: str
    prev_hash: str
    entry_hash: str
    signature: str
