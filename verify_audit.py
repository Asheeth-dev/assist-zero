#!/usr/bin/env python3
"""Independent verifier for an Assist Zero audit bundle. Needs only Python 3.10+ and `cryptography`.

    python verify_audit.py audit_bundle.json [--public-key BASE64]

Checks, for every entry: strict sequence 1..n, the previous-hash link from the session genesis hash, the SHA-256
of the canonical JSON, and the Ed25519 signature; then the signed final root hash (if the exam was submitted).
Payloads stay encrypted: integrity is verified without ever seeing the candidate's answers.
Pass --public-key with the key published by the exam authority to avoid trusting the key inside the bundle.
Exit code 0 = VERIFIED, 1 = CHAIN INVALID, 2 = unreadable input.
"""

import argparse
import base64
import hashlib
import json
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


def canonical_json(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verify(bundle: dict, public_key_b64: str) -> list[str]:
    sid = bundle["session_id"]
    pub = Ed25519PublicKey.from_public_bytes(base64.b64decode(public_key_b64))
    errors, prev = [], sha256_hex(f"assist-zero/genesis/v1|{sid}".encode())
    entries = bundle["entries"]
    if not entries:
        errors.append("bundle has no entries")
    for i, e in enumerate(entries, start=1):
        tag = f"entry #{e.get('seq')}"
        if e["seq"] != i:
            errors.append(f"{tag}: sequence gap (expected {i})")
        if e["prev_hash"] != prev:
            errors.append(f"{tag}: previous-hash link broken")
        h = sha256_hex(canonical_json({"session_id": sid, "seq": e["seq"], "event_type": e["event_type"],
                                       "payload": e["payload"], "timestamp": e["timestamp"], "prev_hash": e["prev_hash"]}))
        if h != e["entry_hash"]:
            errors.append(f"{tag}: content does not match its hash (modified)")
        try:
            pub.verify(base64.b64decode(e["signature"]), e["entry_hash"].encode())
        except (InvalidSignature, ValueError):
            errors.append(f"{tag}: Ed25519 signature invalid")
        prev = e["entry_hash"]
    final = bundle.get("final_root")
    if final:
        if final["root_hash"] != prev:
            errors.append("final root hash does not match the last entry")
        try:
            pub.verify(base64.b64decode(final["signature"]), f"assist-zero/final-root/v1|{sid}|{final['root_hash']}".encode())
        except (InvalidSignature, ValueError):
            errors.append("final root signature invalid")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("bundle", help="audit bundle JSON exported from /api/sessions/<id>/audit/export")
    ap.add_argument("--public-key", help="base64 Ed25519 public key (default: the one in the bundle)")
    a = ap.parse_args()
    try:
        with open(a.bundle, encoding="utf-8") as f:
            bundle = json.load(f)
        errors = verify(bundle, a.public_key or bundle["public_key"])
    except (OSError, ValueError, KeyError) as e:
        print(f"ERROR: cannot read bundle: {e}", file=sys.stderr)
        return 2
    n = len(bundle["entries"])
    print(f"Session {bundle['session_id']}  ·  {n} entries  ·  key {(a.public_key or bundle['public_key'])[:16]}…")
    if bundle.get("final_root"):
        print(f"Final root hash: {bundle['final_root']['root_hash']}")
    else:
        print("Exam not yet submitted: no signed final root (checking entries only).")
    if errors:
        print("CHAIN INVALID")
        for err in errors:
            print(f"  - {err}")
        return 1
    print("VERIFIED: all hashes, links, signatures" + (" and the final root" if bundle.get("final_root") else "") + " are valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
