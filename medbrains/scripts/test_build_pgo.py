#!/usr/bin/env python3
"""Regression tests for build_pgo.sh server training lifecycle and migration 1517 index guard."""
from __future__ import annotations
import os, shutil, socket, stat, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD_PGO = ROOT / "scripts/build_pgo.sh"
MIG1517 = ROOT / "crates/medbrains-db-migrations/src/migrations/1517_verify_invoices_list_index_valid.sql"

def exe(path: Path, body: str) -> Path:
    """Write an executable script file at path."""
    path.parent.mkdir(parents=True, exist_ok=True); path.write_text(body, encoding="utf-8"); path.chmod(path.stat().st_mode | stat.S_IXUSR); return path

class BuildPgoAndMigrationTests(unittest.TestCase):
    """Verify PGO training starts/stops the instrumented server and migration 1517 checks indisvalid."""

    def test_pgo_lifecycle_and_migration_1517_guard(self) -> None:
        """PGO_RUN_LOADTEST=1 manages server + Stage 3, fails on crash/no-profraw; 1517 checks indisvalid."""
        tmp = Path(tempfile.mkdtemp(prefix="mb-pgo-test-")); self.addCleanup(shutil.rmtree, tmp, True)
        bd, pgo, log, sr = tmp / "bin", tmp / "pgo", tmp / "cargo.log", tmp / "sysroot"
        exe(sr / "lib/rustlib/stub/bin/llvm-profdata", f'#!{sys.executable}\nimport pathlib,sys\npathlib.Path(sys.argv[3]).write_text("m")\n')
        exe(bd / "rustc", f'#!/bin/sh\n[ "$1" = "--print" ] && echo "{sr}" || echo "host: stub"\n')
        exe(bd / "cargo", f'#!{sys.executable}\nimport os,sys,urllib.request\nopen("{log}","a").write(f"{{sys.argv[1:]}}|{{os.environ.get(\'RUSTFLAGS\',\'\')}}\\n")\nif "medbrains-loadtest" in sys.argv: assert urllib.request.urlopen(sys.argv[sys.argv.index("--url")+1]+"/api/health").status==200\n')
        with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
        run = lambda body: subprocess.run(["bash", str(BUILD_PGO), "--url", f"http://127.0.0.1:{port}"], capture_output=True, text=True, check=False, env={**os.environ, "PATH": f"{bd}:{os.environ.get('PATH', '')}", "PGO_DIR": str(pgo), "PGO_RUN_LOADTEST": "1", "PGO_SERVER_BIN": str(exe(tmp / "srv", body)), "PGO_READY_TIMEOUT_SECS": "5", "PGO_SKIP_BUILD_GUARD": "1"})
        stub = lambda f: f'#!{sys.executable}\nimport http.server,os,pathlib,signal,sys\nclass H(http.server.BaseHTTPRequestHandler):\n def do_GET(self): self.send_response(200); self.end_headers()\n def log_message(self,*a): pass\nsignal.signal(signal.SIGTERM, lambda *a: ({f}, sys.exit(0)))\nhttp.server.HTTPServer(("127.0.0.1",{port}), H).serve_forever()\n'
        res = run(stub('pathlib.Path(os.environ["LLVM_PROFILE_FILE"].replace("%p","1").replace("%m","1")).write_bytes(b"r")'))
        self.assertEqual(res.returncode, 0, res.stderr)
        t = log.read_text(encoding="utf-8")
        self.assertTrue("profile-generate=" in t and "medbrains-loadtest" in t and "profile-use=" in t)
        self.assertNotEqual(run("#!/bin/sh\nexit 1\n").returncode, 0)
        self.assertNotEqual(run(stub("None")).returncode, 0)
        sql = MIG1517.read_text(encoding="utf-8")
        self.assertTrue(all(k in sql for k in ("idx_invoices_tenant_created_live", "indisvalid", "RAISE EXCEPTION", "SET LOCAL lock_timeout")))

if __name__ == "__main__":
    unittest.main()
