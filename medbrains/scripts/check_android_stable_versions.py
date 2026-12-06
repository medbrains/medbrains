#!/usr/bin/env python3
"""The Android apps build only on stable library releases.

    python3 scripts/check_android_stable_versions.py               # check (make check-android-stable)
    python3 scripts/check_android_stable_versions.py --self-test

A hospital app does not ship alpha, beta, release-candidate, milestone, dev or
snapshot libraries. #6424 (Dependabot) moved Material3 from one alpha to the
next, which pulled Compose 1.14.0-alpha01 in transitively; that needed a newer
compileSdk and every module stopped building. Dependabot keeps proposing
pre-releases for as long as the current version is one, so the catalogue and
every module's resolved lockfile are scanned here, in a required job.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ANDROID = Path(__file__).resolve().parent.parent / "apps" / "android"
PRE_RELEASE = re.compile(r"[-.](?:alpha|beta|rc|dev|eap|snapshot|m\d)", re.IGNORECASE)
CATALOGUE_VERSION = re.compile(r'"(\d+(?:\.\d+)*[^"]*)"')

# AGP pulls jetifier into the root buildscript classpath (build-machine tool, never
# packaged into any APK), and 1.0.0-beta10 is jetifier's final upstream release.
BUILDSCRIPT_ALLOWLIST = frozenset({
    "com.android.tools.build.jetifier:jetifier-core:1.0.0-beta10",
    "com.android.tools.build.jetifier:jetifier-processor:1.0.0-beta10",
})


def find_pre_releases(name: str, text: str) -> list[str]:
    """Every `name:line: coordinate` whose version is a pre-release.

    Lockfile lines are `group:artifact:version=configurations`; catalogue lines
    carry versions as quoted strings starting with a digit.
    """
    hits = []
    for number, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("#"):
            continue
        if name.endswith(".lockfile"):
            coord = line.split("=", 1)[0].strip()
            if name == "buildscript-gradle.lockfile" and coord in BUILDSCRIPT_ALLOWLIST:
                continue
            versions = [coord.rsplit(":", 1)[-1]]
        else:
            versions = CATALOGUE_VERSION.findall(line)
        if any(PRE_RELEASE.search(v) for v in versions):
            hits.append(f"{name}:{number}: {line.split('=', 1)[0].strip()}")
    return hits


def main() -> int:
    """Scan the version catalogue and every gradle lockfile; non-zero on a pre-release."""
    files = [ANDROID / "gradle" / "libs.versions.toml", *sorted(ANDROID.glob("**/*gradle.lockfile"))]
    hits = [
        hit
        for path in files
        if "build" not in path.relative_to(ANDROID).parts
        for hit in find_pre_releases(str(path.relative_to(ANDROID)), path.read_text())
    ]
    for hit in hits:
        print(f"pre-release Android dependency: {hit}", file=sys.stderr)
    if hits:
        print("Use the latest stable release instead (medbrains/docs/DECISIONS.md, #6424).", file=sys.stderr)
        return 1
    print(f"android versions: {len(files)} files, all stable")
    return 0


def self_test() -> int:
    """Pre-releases are caught in both file shapes; stable and -android/-jre suffixes pass."""
    assert find_pre_releases("libs.versions.toml", 'material3 = "1.6.0-alpha01"')
    assert find_pre_releases("libs.versions.toml", 'x = "2.0.0-RC1"')
    assert find_pre_releases("libs.versions.toml", 'x = "1.0.0-beta02"')
    assert find_pre_releases("a/gradle.lockfile", "androidx.compose.ui:ui:1.14.0-alpha01=debugCompileClasspath")
    assert find_pre_releases("a/gradle.lockfile", "org.x:y:3.0.0-M2=releaseRuntimeClasspath")
    assert not find_pre_releases("libs.versions.toml", 'material3 = "1.5.0"\nguava = "33.8.0-android"')
    assert not find_pre_releases("libs.versions.toml", '# was "1.5.0-alpha28"')
    assert not find_pre_releases("a/gradle.lockfile", "com.google.guava:guava:33.8.0-android=debugCompileClasspath")
    assert not find_pre_releases("a/gradle.lockfile", "org.jetbrains:annotations:23.0.0=releaseRuntimeClasspath")
    assert not find_pre_releases(
        "buildscript-gradle.lockfile",
        "com.android.tools.build.jetifier:jetifier-core:1.0.0-beta10=classpath",
    )
    assert find_pre_releases(
        "app-staff/gradle.lockfile",
        "com.android.tools.build.jetifier:jetifier-core:1.0.0-beta10=releaseRuntimeClasspath",
    )
    assert find_pre_releases(
        "buildscript-gradle.lockfile",
        "com.android.tools.build:gradle:9.6.0-alpha01=classpath",
    )
    print("self-test ok")
    return 0


if __name__ == "__main__":
    sys.exit(self_test() if "--self-test" in sys.argv else main())
