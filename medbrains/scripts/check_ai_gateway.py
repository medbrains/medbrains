#!/usr/bin/env python3
"""No new place reaches an AI model outside the provider layer (RFC-AI-GATEWAY.md, G0).

    python3 scripts/check_ai_gateway.py              # check (CI, make check-all)
    python3 scripts/check_ai_gateway.py --self-test

Every AI call is to go through one kernel gateway (`kernel::ai`) and, beneath it, one provider
layer (`medbrains-server-services/src/llm.rs`). This ratchet finds the code that builds a model
client or calls an inference engine itself: a rig provider, an OpenAI-compatible
`/chat/completions` or `/audio/transcriptions` POST, whisper.cpp's `/inference`, a known AI
provider host, a spawned tesseract / whisper / llama / ollama, or the AI service's socket.

Sites are counted per file, in Rust sources and the web and native apps (tests and comment lines
left out), and compared with `scripts/ai_gateway_baseline.txt`, today's known sites. A new file
or a higher count fails. So does a count below its line, or a line whose file has none left: the
PR that moves a site lowers or deletes its line, so no stale headroom lets a new call back in.
The baseline only goes down; at G8 only the permanent exceptions are left.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / "scripts/ai_gateway_baseline.txt"
PROVIDER_LAYER = {
    "crates/medbrains-server-services/src/llm.rs",
    "crates/medbrains-server-services/src/llm/anthropic.rs",
}
SOURCES = ["crates/*/src/**.rs", "apps/**.ts", "apps/**.tsx", "apps/**.swift", "apps/**.kt",
           "packages/**.ts", "packages/**.tsx"]
TEST_PATH = re.compile(r"(^|/)(tests?|__tests__|e2e|androidTest|test)/|\.(test|spec)\.tsx?$|Tests?\.(swift|kt)$")
SITE = re.compile(
    r"rig::providers"
    r"|/chat/completions|/audio/transcriptions|/inference\""
    r"|api\.anthropic\.com|bedrock-runtime|api\.openai\.com|openrouter\.ai"
    r"|api\.sarvam\.ai|api\.deepgram\.com"
    r"|Command::new\(\s*\"(tesseract|whisper[^\"]*|llama[^\"]*|ollama)\""
    r"|medbrains-ai/ai\.sock"
)


def count_sites(text: str) -> int:
    """How many lines of one source file reach a model or inference engine, comments skipped."""
    return sum(
        1
        for line in text.splitlines()
        if not line.lstrip().startswith(("//", "*", "/*")) and SITE.search(line)
    )


def measure() -> dict[str, int]:
    """Site counts for every tracked source file outside the provider layer that has any."""
    out = subprocess.run(["git", "ls-files", "--", *SOURCES], cwd=ROOT, capture_output=True,
                         text=True, check=True).stdout
    counts: dict[str, int] = {}
    for rel in out.splitlines():
        if rel in PROVIDER_LAYER or TEST_PATH.search(rel):
            continue
        n = count_sites((ROOT / rel).read_text(encoding="utf-8", errors="replace"))
        if n:
            counts[rel] = n
    return counts


def parse_baseline(text: str) -> dict[str, int]:
    """`<path> <count>` lines to a dict; `#` lines carry each entry's reason and are skipped."""
    rows = (line.split() for line in text.splitlines() if line.strip() and not line.startswith("#"))
    return {path: int(count) for path, count in rows}


def compare(now: dict[str, int], baseline: dict[str, int]) -> list[str]:
    """Every difference from the baseline: a new file or higher count, or a line left too high."""
    failures = []
    for path, n in sorted(now.items()):
        was = baseline.get(path, 0)
        if n > was:
            failures.append(f"{path}: {n} AI call site(s), baseline {was}. Call the model through "
                            "the provider layer (llm.rs), or kernel::ai once it lands, not directly")
        elif n < was:
            failures.append(f"{path}: {was} -> {n}, lower its baseline line in this PR")
    for path in sorted(baseline.keys() - now.keys()):
        failures.append(f"{path}: no sites left, delete its baseline line in this PR")
    return failures


def self_test() -> None:
    """Fail if the scan stops telling a call site from a mention, or the ratchet stops ratcheting."""
    assert count_sites('let url = format!("{base}/chat/completions");') == 1
    assert count_sites('tokio::process::Command::new("tesseract")') == 1
    assert count_sites('Command::new( "whisper-cli" )') == 1
    assert count_sites('use rig::providers::openai;\nlet h = "https://api.openai.com/v1";') == 2
    assert count_sites('format!("{}/inference", base)') == 1
    assert count_sites("/// posts to /chat/completions\n// api.anthropic.com\n * openrouter.ai") == 0
    assert count_sites('Command::new("git")\nlet s = "inference";') == 0
    assert parse_baseline("# why\na.rs 2\n\nb.rs 1\n") == {"a.rs": 2, "b.rs": 1}
    assert compare({"a.rs": 2}, {"a.rs": 2}) == []
    fail = compare({"a.rs": 2, "new.rs": 1}, {"a.rs": 2})
    assert len(fail) == 1 and "new.rs" in fail[0]
    assert len(compare({"a.rs": 3}, {"a.rs": 2})) == 1
    fail = compare({"a.rs": 1}, {"a.rs": 2, "b.rs": 1})
    assert len(fail) == 2 and "lower" in fail[0] and "delete its baseline line" in fail[1]
    assert TEST_PATH.search("crates/x/tests/t.rs") and TEST_PATH.search("apps/web/src/a.test.ts")
    assert not TEST_PATH.search("crates/x/src/latest.rs")
    print("self-test passed")


def main() -> int:
    """Compare today's AI call sites with the baseline; exit 1 on any difference."""
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return 0
    failures = compare(measure(), parse_baseline(BASELINE.read_text(encoding="utf-8")))
    if failures:
        print("AI call sites differ from the baseline (RFC-AI-GATEWAY.md):")
        for failure in failures:
            print(f"  {failure}")
        return 1
    print("✓ no new AI call site outside the gateway")
    return 0


if __name__ == "__main__":
    sys.exit(main())
