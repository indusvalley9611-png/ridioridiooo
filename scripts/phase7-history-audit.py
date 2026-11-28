"""Redacted audit of unique reachable Git blobs. No raw match or filename is emitted.

A finding is a candidate for secure triage, not proof of a live credential.
Only refs available in the checkout are covered; inaccessible forks, deleted refs,
binary material, oversized blobs, and unrecognized credential formats are excluded.
"""
import base64
import collections
import json
import re
import subprocess

MAX_BLOB = 2 * 1024 * 1024
PATTERNS = {
    "brevo": rb"\b(?:xsmtpsib|xkeysib)-[A-Za-z0-9-]{20,}",
    "supabase_private": rb"\bsb_secret_[A-Za-z0-9_-]{15,}",
    "stripe_private": rb"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}",
    "stripe_webhook": rb"\bwhsec_[A-Za-z0-9]{24,}",
    "github": rb"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})",
    "aws_access": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "private_key": rb"-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----",
}
JWT = re.compile(rb"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")


def classify(content):
    categories = {name for name, pattern in PATTERNS.items() if re.search(pattern, content)}
    for match in JWT.finditer(content):
        try:
            part = match.group().split(b".")[1]
            claims = json.loads(base64.urlsafe_b64decode(part + b"=" * (-len(part) % 4)))
            if isinstance(claims, dict) and claims.get("role") in {"service_role", "authenticated"}:
                categories.add("privileged_jwt")
        except (ValueError, UnicodeError, TypeError):
            continue
    return categories


def audit():
    shallow = subprocess.check_output(["git", "rev-parse", "--is-shallow-repository"]).strip()
    if shallow != b"false":
        raise SystemExit("History audit requires a non-shallow checkout")
    objects = subprocess.check_output(
        ["git", "rev-list", "--objects", "--all", "--no-object-names"]
    ).splitlines()
    metadata = subprocess.check_output(
        ["git", "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
        input=b"\n".join(objects) + b"\n",
    ).splitlines()
    summary = collections.Counter()
    categories = collections.Counter()
    # Do not store credential values, object identifiers or source paths in output.
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as reader:
        for line in metadata:
            parts = line.split()
            if len(parts) != 3:
                raise SystemExit("Unresolved Git object; audit incomplete")
            oid, kind, size = parts
            if kind != b"blob":
                continue
            summary["reachable_blobs"] += 1
            if int(size) > MAX_BLOB:
                summary["oversized_skipped"] += 1
                continue
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            header = reader.stdout.readline().split()
            if len(header) != 3 or header[0] != oid or header[1] != b"blob":
                raise SystemExit("Unexpected Git object response")
            content = reader.stdout.read(int(header[2]))
            if reader.stdout.read(1) != b"\n":
                raise SystemExit("Truncated Git object response")
            if b"\0" in content:
                summary["binary_skipped"] += 1
                continue
            summary["text_blobs_scanned"] += 1
            matches = classify(content)
            if matches:
                summary["candidate_blobs"] += 1
                categories.update(matches)
        reader.stdin.close()
        if reader.wait() != 0:
            raise SystemExit("Git object reader failed")
    return {"counts": dict(summary), "candidate_categories": dict(categories)}


if __name__ == "__main__":
    print("PHASE7_REDACTED_HISTORY_AUDIT " + json.dumps(audit(), sort_keys=True))
