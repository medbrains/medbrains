#!/usr/bin/env python3
"""Unit tests for the OS appliance CERT-In 180-day tamper-evident log archiver."""
from __future__ import annotations
import datetime, hashlib, hmac, json, os, shutil, stat, subprocess, sys, tarfile, tempfile, unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "os/mkosi.extra/usr/lib/medbrains/log-archive"
STANDALONE_SCRIPT = Path(__file__).resolve().parent.parent / "deploy/standalone/medbrains-log-archive"

def run_cli(*args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    """Execute the log-archive CLI script and return the completed process."""
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False, env=env)

class LogArchiveTests(unittest.TestCase):
    """End-to-end verification of hash-chaining, tamper detection, retention, and export."""

    def setUp(self) -> None:
        """Create an isolated temporary directory and register cleanup."""
        self.tmp = Path(tempfile.mkdtemp(prefix="mb-log-archive-test-"))
        self.root = self.tmp / "archive"
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def _archive_day(self, day: str, content: str, env: dict[str, str] | None = None, extra: tuple[str, ...] = ()) -> None:
        """Archive a synthetic log payload for a given ISO date and assert success."""
        src = self.tmp / f"{day}.log"
        src.write_text(content, encoding="utf-8")
        self.assertEqual(run_cli("archive", "--date", day, "--root", str(self.root), "--input-file", str(src), *extra, env=env).returncode, 0)

    def test_three_day_chain_builds_and_verifies(self) -> None:
        """A 3-day hash chain links prev_day_sha256 sequentially and passes verify."""
        days = ["2026-10-01", "2026-10-02", "2026-10-03"]
        for d in days:
            self._archive_day(d, f"log-entry-{d}\n")
        self.assertEqual(run_cli("verify", "--root", str(self.root)).returncode, 0)
        ms = [json.loads((self.root / d / "manifest.json").read_text()) for d in days]
        self.assertEqual([ms[0]["prev_day_sha256"], ms[1]["prev_day_sha256"], ms[2]["prev_day_sha256"]], ["0" * 64, ms[0]["chain_sha256"], ms[1]["chain_sha256"]])
        self.assertEqual(run_cli("verify", "--root", str(self.root), "--expected-head", ms[2]["chain_sha256"]).returncode, 0)
        self.assertNotEqual(run_cli("verify", "--root", str(self.root), "--expected-head", "f" * 64).returncode, 0)

    def test_one_byte_tamper_and_missing_link_fail_verify(self) -> None:
        """Flipping a single byte or deleting a middle day causes verify to fail non-zero."""
        for d in ("2026-10-01", "2026-10-02", "2026-10-03"):
            self._archive_day(d, f"payload-{d}\n")
        target = self.root / "2026-10-02" / "logs.gz"
        raw = bytearray(target.read_bytes())
        raw[0] ^= 0x01
        target.write_bytes(bytes(raw))
        self.assertNotEqual(run_cli("verify", "--root", str(self.root)).returncode, 0)
        shutil.rmtree(self.root / "2026-10-02")
        self.assertNotEqual(run_cli("verify", "--root", str(self.root)).returncode, 0)

    def test_180_day_retention_keeps_day_180_and_prunes_day_181(self) -> None:
        """Prune strictly preserves age <= 180 days, removes day 181, and updates chain anchor."""
        d181, d180, d0 = [(datetime.date(2026, 10, 1) - datetime.timedelta(days=n)).isoformat() for n in (181, 180, 0)]
        for d in (d181, d180, d0):
            self._archive_day(d, f"entry-{d}\n")
        self.assertEqual(run_cli("prune", "--root", str(self.root), "--retention-days", "180", "--today", d0).returncode, 0)
        self.assertTrue(not (self.root / d181).exists() and (self.root / d180).exists() and (self.root / d0).exists())
        self.assertEqual(json.loads((self.root / "chain-anchor.json").read_text())["pruned_through"], d181)
        self.assertEqual(run_cli("verify", "--root", str(self.root)).returncode, 0)

    def test_export_range_produces_verified_tarball(self) -> None:
        """Export bundles requested days, chain-proof.json, and matching SHA256SUMS."""
        for d in ("2026-10-01", "2026-10-02", "2026-10-03"):
            self._archive_day(d, f"incident-{d}\n")
        bundle = self.tmp / "incident.tar.gz"
        self.assertEqual(run_cli("export", "--root", str(self.root), "--from", "2026-10-01", "--to", "2026-10-02", "--out", str(bundle)).returncode, 0)
        with tarfile.open(bundle, "r:gz") as tf:
            names = set(tf.getnames())
            self.assertTrue({"chain-proof.json", "SHA256SUMS", "2026-10-01/logs.gz", "2026-10-02/manifest.json"} <= names and "2026-10-03/logs.gz" not in names)
            proof = json.loads(tf.extractfile("chain-proof.json").read().decode("utf-8"))
            self.assertEqual([m["date"] for m in proof["days"]], ["2026-10-01", "2026-10-02"])
            for line in tf.extractfile("SHA256SUMS").read().decode("utf-8").strip().splitlines():
                want, rel = line.split("  ", 1)
                self.assertEqual(hashlib.sha256(tf.extractfile(rel).read()).hexdigest(), want)
        (self.root / "2026-10-02" / "logs.gz").write_bytes(b"tampered")
        self.assertNotEqual(run_cli("export", "--root", str(self.root), "--from", "2026-10-01", "--to", "2026-10-02", "--out", str(self.tmp / "bad.tar.gz")).returncode, 0)

    def test_age_sealing_and_verify(self) -> None:
        """When AGE_RECIPIENTS_FILE is set, archive seals with age -R and verifies cleanly."""
        bin_dir, rec = self.tmp / "bin", self.tmp / "recipients.txt"
        bin_dir.mkdir()
        fake_age = bin_dir / "age"
        fake_age.write_text('#!/bin/sh\n{ echo AGE-STUB; cat "$5"; } > "$4"\n', encoding="utf-8")
        fake_age.chmod(fake_age.stat().st_mode | stat.S_IXUSR)
        rec.write_text("age1stubrecipient\n", encoding="utf-8")
        self._archive_day("2026-10-05", "sealed-entry\n", env={**os.environ, "PATH": f"{bin_dir}:{os.environ.get('PATH', '')}", "AGE_RECIPIENTS_FILE": str(rec)})
        m = json.loads((self.root / "2026-10-05" / "manifest.json").read_text())
        self.assertTrue(m["sealed"] and m["archive_file"] == "logs.gz.age" and (self.root / "2026-10-05" / "logs.gz.age").exists() and not (self.root / "2026-10-05" / "logs.gz").exists())
        self.assertEqual(run_cli("verify", "--root", str(self.root)).returncode, 0)

    def test_hmac_chain_verify_and_downgrade_refusal(self) -> None:
        """Keyed HMAC-SHA256 archives require the key to verify/prune/export and refuse downgrade."""
        kf, bad_k = self.tmp / "hmac.key", self.tmp / "wrong.key"
        kf.write_text("cert-in-hmac-secret\n"); bad_k.write_text("wrong\n")
        self._archive_day("2026-10-01", "d1\n", extra=("--hmac-key-file", str(kf)))
        self._archive_day("2026-10-02", "d2\n", env={**os.environ, "LOG_ARCHIVE_HMAC_KEY_FILE": str(kf)})
        m1 = json.loads((self.root / "2026-10-01/manifest.json").read_text())
        self.assertEqual((m1["chain_alg"], m1["chain_sha256"]), ("hmac-sha256", hmac.new(b"cert-in-hmac-secret", f"{'0'*64}:2026-10-01:{m1['archive_sha256']}".encode(), hashlib.sha256).hexdigest()))
        self.assertEqual(run_cli("verify", "--root", str(self.root), "--hmac-key-file", str(kf)).returncode, 0)
        for bad in ((), ("--hmac-key-file", str(bad_k))):
            self.assertNotEqual(run_cli("verify", "--root", str(self.root), *bad).returncode, 0)
        (self.tmp / "d3.log").write_text("u\n")
        self.assertNotEqual(run_cli("archive", "--date", "2026-10-03", "--root", str(self.root), "--input-file", str(self.tmp / "d3.log")).returncode, 0)
        self.assertEqual(run_cli("export", "--root", str(self.root), "--hmac-key-file", str(kf), "--from", "2026-10-01", "--to", "2026-10-02", "--out", str(self.tmp / "h.tgz")).returncode, 0)
        self.assertEqual(run_cli("prune", "--root", str(self.root), "--hmac-key-file", str(kf), "--retention-days", "1", "--today", "2026-10-03").returncode, 0)
        m2p = self.root / "2026-10-02/manifest.json"; m2 = json.loads(m2p.read_text()); m2["chain_alg"] = "sha256"
        m2["chain_sha256"] = hashlib.sha256(f"{m2['prev_day_sha256']}:2026-10-02:{m2['archive_sha256']}".encode()).hexdigest(); m2p.write_text(json.dumps(m2))
        self.assertNotEqual(run_cli("verify", "--root", str(self.root), "--hmac-key-file", str(kf)).returncode, 0)

    def test_standalone_shell_hmac_manifest(self) -> None:
        """Standalone medbrains-log-archive writes HMAC-SHA256 chain_sha256 and chain_alg when keyed."""
        bd, s3, st = self.tmp / "shbin", self.tmp / "s3", self.tmp / "state"; bd.mkdir(); s3.mkdir()
        for n, b in (("date", "#!/bin/sh\necho 2026-10-02\n"), ("journalctl", "#!/bin/sh\necho '{\"M\":1}'\n"), ("sha256sum", f'#!{sys.executable}\nimport hashlib,sys\nprint(hashlib.sha256(open(sys.argv[1],"rb").read() if len(sys.argv)>1 else sys.stdin.buffer.read()).hexdigest()+"  -")\n'), ("aws", f'#!{sys.executable}\nimport pathlib,shutil,sys\nshutil.copyfile(sys.argv[3],pathlib.Path("{s3}")/pathlib.Path(sys.argv[4]).name)\n')):
            p = bd / n; p.write_text(b); p.chmod(p.stat().st_mode | stat.S_IXUSR)
        kf = self.tmp / "sh.key"; kf.write_text("sh-secret\n")
        res = subprocess.run(["bash", str(STANDALONE_SCRIPT), "--hmac-key-file", str(kf), "2026-10-01"], capture_output=True, text=True, check=False, env={**os.environ, "PATH": f"{bd}:{os.environ.get('PATH', '')}", "LOG_ARCHIVE_BUCKET": "b", "LOG_ARCHIVE_FILES": str(self.tmp / "none*"), "LOG_ARCHIVE_STATE_DIR": str(st)})
        self.assertEqual(res.returncode, 0, res.stderr)
        m = json.loads((s3 / "manifest.json").read_text())
        self.assertEqual((m["chain_alg"], m["chain_sha256"]), ("hmac-sha256", hmac.new(b"sh-secret", f"{'0'*64}:2026-10-01:{m['archive_sha256']}:".encode(), hashlib.sha256).hexdigest()))

if __name__ == "__main__":
    unittest.main()
