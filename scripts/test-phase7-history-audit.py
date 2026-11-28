"""Verify the history audit detects a removed synthetic candidate without exposing it."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile

source = Path(__file__).with_name("phase7-history-audit.py").resolve()
spec = importlib.util.spec_from_file_location("history_audit", source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def run():
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        def git(*args):
            subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)
        git("init")
        git("config", "user.email", "synthetic@example.invalid")
        git("config", "user.name", "Synthetic CI")
        candidate = "sb_" + "secret_" + "A" * 32
        (root / "fixture.txt").write_text(candidate)
        git("add", "fixture.txt")
        git("commit", "-m", "synthetic candidate")
        (root / "fixture.txt").write_text("removed")
        git("add", "fixture.txt")
        git("commit", "-m", "remove synthetic candidate")
        result = subprocess.run([os.sys.executable, str(source)], cwd=root, check=True,
                                capture_output=True, text=True)
        assert candidate not in result.stdout and candidate not in result.stderr
        assert "fixture.txt" not in result.stdout
        report = json.loads(result.stdout.split(" ", 1)[1])
        assert report["counts"]["text_blobs_scanned"] == 2
        assert report["counts"]["candidate_blobs"] == 1
        assert report["candidate_categories"] == {"supabase_private": 1}
        assert module.classify(b"ordinary text") == set()
    print("PASS redacted history audit: removed synthetic candidate detected without raw output")


if __name__ == "__main__":
    run()
