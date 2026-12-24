"""Invigilator passcode hashing (stdlib scrypt) and a small failed-attempt lockout.

CLI: python -m app.security hash <passcode>   -> prints a value for INVIGILATOR_PASSCODE_HASH
"""

import base64
import hashlib
import hmac
import logging
import secrets
import sys
import time
from functools import cache

from .config import settings

log = logging.getLogger("assist_zero.security")
N, R, P = 2**14, 8, 1


def hash_passcode(passcode: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(passcode.encode(), salt=salt, n=N, r=R, p=P)
    return f"scrypt${N}${R}${P}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def check_passcode(passcode: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, dk = stored.split("$")
        got = hashlib.scrypt(passcode.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p))
        return hmac.compare_digest(got, base64.b64decode(dk))
    except ValueError:
        return False


@cache
def passcode_hash(kind: str) -> str:
    """kind: "invigilator" opens the dashboard; "approval" is typed on the candidate's screen and opens nothing else."""
    if stored := getattr(settings, f"{kind}_passcode_hash"):
        return stored
    dev = secrets.token_hex(4)
    log.warning("%s_PASSCODE_HASH not set. Dev %s passcode for this run: %s", kind.upper(), kind, dev)
    print(f"\n*** Assist Zero dev {kind} passcode (this run only): {dev} ***\n", flush=True)
    return hash_passcode(dev)


class Lockout:
    """shortcut: in-memory per process, resets on restart; move to the DB if running multiple workers."""

    def __init__(self, max_failures: int = 5, window_s: int = 900):
        self.max, self.window, self.fails = max_failures, window_s, {}

    def locked_for(self, key: str) -> int:
        recent = [t for t in self.fails.get(key, []) if time.monotonic() - t < self.window]
        self.fails[key] = recent
        return int(self.window - (time.monotonic() - recent[0])) if len(recent) >= self.max else 0

    def fail(self, key: str) -> None:
        self.fails.setdefault(key, []).append(time.monotonic())

    def reset(self, key: str) -> None:
        self.fails.pop(key, None)


if __name__ == "__main__" and sys.argv[1:2] == ["hash"] and len(sys.argv) == 3:
    print(hash_passcode(sys.argv[2]))
