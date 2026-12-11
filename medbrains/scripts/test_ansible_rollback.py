#!/usr/bin/env python3
"""Regression test: Ansible rescue never deletes or overwrites the live binary on pre-swap failure."""

from pathlib import Path
import re

SITE_YML = Path(__file__).resolve().parents[1] / "infra" / "ansible" / "site.yml"


def test_rollback_guards() -> None:
    """Verify atomic snapshot, explicit swap flag, and pre-swap protection in site.yml."""
    block_part, rescue_part = SITE_YML.read_text(encoding="utf-8").split("      rescue:", 1)
    assert "mv -Tf {{ medbrains_prev }}.tmp {{ medbrains_prev }}" in block_part
    assert "when: current_bin.stat.exists" in block_part
    assert block_part.index("register: prev_snapshot") < block_part.index("register: binary_swap")
    assert "mv -Tf {{ medbrains_bin }}.new {{ medbrains_bin }}" in block_part
    assert re.search(
        r"when:\s+binary_swap is defined and binary_swap is succeeded and binary_swap is not skipped",
        rescue_part,
    )
    assert "prev_snapshot is succeeded" in rescue_part and "rollback_stat" not in rescue_part
    print("test_ansible_rollback: ok")


if __name__ == "__main__":
    test_rollback_guards()
