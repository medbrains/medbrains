#!/usr/bin/env python3
"""Builds the inputs and the finish of the MedBrains test report (tests.medbrains.in).

The nightly E2E run (.github/workflows/e2e.yml) calls it between the test runs and
`allure generate` (config: apps/web/allurerc.mjs):

  label  <results-dir> <app>     fill epic/feature/story where a test set none
  junit  <xml|dir> <out> <app>   turn JUnit XML (server, web, website, android, ios) into Allure
  badge  <out.json> <dir>...     the shields.io endpoint JSON for the README badge
  hydrate-history <dir> <out> [n] decompress newest n *.jsonl.gz snapshots into one JSONL
  snapshot-history <in> <out.gz> write the newest JSONL line deterministically gzipped
  theme  <report-dir>            MedBrains colours, fonts, logo and header links; drops
                                 the report's built-in Google Analytics tag
  --self-test                    check the above, and the theme's WCAG 2.2 AA contrast

Standard library only, so the job needs nothing installed for it.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import re
import shutil
import sys
import tempfile
import uuid
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
LOGO = REPO / "website/public/logo/medbrains-mark.svg"
DOCS_URL = "https://docs.medbrains.in"
SOURCE_URL = "https://github.com/medbrains/medbrains"

# Allure statuses as the badge counts them; broken (an error, not an assertion) is a failure.
BADGE_BUCKET = {"passed": "passed", "failed": "failed", "broken": "failed"}
BADGE_GREEN = "24A148"
BADGE_RED = "DA1E28"
JUNIT_APPS = ("server", "web", "website", "android", "ios")

def labels_of(result: dict) -> dict[str, str]:
    """The first value of each label name on an Allure result."""
    found: dict[str, str] = {}
    for label in result.get("labels", []):
        found.setdefault(label.get("name", ""), label.get("value", ""))
    return found


def module_of(file_path: str) -> str:
    """The module a spec or test file covers, read from its name: `pharmacy-dispense.spec.ts`
    and `pharmacy.test.tsx` are both "pharmacy". A test sets `feature` itself to override."""
    stem = Path(file_path).name.split(".")[0]
    return re.split(r"[-_]", stem)[0] or stem


def source_file_of(labels: dict[str, str]) -> str:
    """The test file, from the reporter's `suite` label (Playwright) or `package`
    (`@medbrains/web.src.pages.x.test.tsx`, Vitest; `mock/foo.spec.ts`, Playwright)."""
    if labels.get("suite", "").endswith((".ts", ".tsx")):
        return labels["suite"]
    raw_package = labels.get("package", "")
    if raw_package.endswith((".spec.ts", ".spec.tsx")) and not raw_package.startswith("@"):
        return raw_package
    package = raw_package.split(".", 1)[-1]
    parts = package.split(".")
    return "/".join(parts[:-3]) + "/" + ".".join(parts[-3:]) if len(parts) > 3 else package


def fill_labels(result: dict, app: str) -> dict:
    """Adds epic (app), feature (module) and story (scenario) labels the test did not set,
    so the report groups every test app → module → scenario."""
    labels = labels_of(result)
    source = source_file_of(labels)
    if source.startswith("src/"):  # Vitest: the describe block, else the file
        scenario = labels.get("parentSuite") or Path(source).name.split(".")[0]
    else:  # Playwright: the describe block, else the spec file
        scenario = labels.get("subSuite") or Path(source).name.split(".")[0]
    wanted = {"epic": app, "feature": module_of(source), "story": scenario}
    for name, value in wanted.items():
        if name not in labels and value:
            result.setdefault("labels", []).append({"name": name, "value": value})
    return result


# Videos and Playwright traces stay in the run's playwright-report artifact; in the published
# report, committed nightly to medbrains/tests, they would grow that repository without end.
HEAVY_ATTACHMENTS = {"video/webm", "application/vnd.allure.playwright-trace"}


def drop_heavy_attachments(node: dict, results_dir: Path) -> None:
    """Removes video and trace attachments from a result and its steps, files included."""
    kept = []
    for attachment in node.get("attachments", []):
        if attachment.get("type") in HEAVY_ATTACHMENTS:
            (results_dir / attachment.get("source", "")).unlink(missing_ok=True)
        else:
            kept.append(attachment)
    node["attachments"] = kept
    for step in node.get("steps", []):
        drop_heavy_attachments(step, results_dir)


def label_dir(results_dir: Path, app: str) -> int:
    """Fills the grouping labels on every result file in a directory and drops its heavy
    attachments; returns how many results."""
    count = 0
    for path in results_dir.glob("*-result.json"):
        result = json.loads(path.read_text())
        drop_heavy_attachments(result, results_dir)
        path.write_text(json.dumps(fill_labels(result, app)))
        count += 1
    return count


def junit_grouping(case: ET.Element, suite_name: str, app: str) -> tuple[str, str, list[dict]]:
    """Full name, display name and grouping labels of a JUnit testcase across product surfaces.

    server (nextest): crate is module, test module path is scenario. android (Gradle JUnit):
    module is package under `com.medbrains.`, scenario is class name. ios (SwiftPM XCTest):
    module is test target without `Tests`, scenario is class name. web/website: file stem is
    module, describe block is scenario."""
    owner = case.get("classname") or suite_name
    name = case.get("name", "")
    if app == "server":
        module = owner.split("::")[0].removeprefix("medbrains-")
        scenario = name.rsplit("::", 1)[0] if "::" in name else owner
        title, framework, language = name.rsplit("::", 1)[-1], "cargo-nextest", "rust"
        full_name = f"{owner}::{name}"
    elif app == "android":
        cls = owner.rsplit(".", 1)[-1]
        pkg = owner.rsplit(".", 1)[0] if "." in owner else ""
        module = pkg.removeprefix("com.medbrains.").split(".")[0] if pkg else cls
        scenario, title, framework, language = cls, name, "junit", "kotlin"
        full_name = f"{owner}#{name}"
    elif app == "ios":
        target, _, cls = owner.partition(".")
        module = target.removesuffix("Tests") or target
        scenario, title, framework, language = cls or owner, name, "xctest", "swift"
        full_name = f"{owner}.{name}"
    else:
        parts = name.split(" > ")
        module = module_of(owner)
        scenario = parts[0] if len(parts) > 1 else Path(owner).name.split(".")[0]
        framework = "playwright" if app == "website" else "vitest"
        title, language = parts[-1], "javascript"
        full_name = f"{owner}#{name}"
    labels = [
        {"name": "epic", "value": app},
        {"name": "feature", "value": module},
        {"name": "story", "value": scenario},
        {"name": "framework", "value": framework},
        {"name": "language", "value": language},
    ]
    return full_name, title, labels


def timestamp_ms(stamp: str | None) -> int:
    """Parses an ISO-8601 JUnit timestamp to UTC epoch milliseconds, defaulting to now."""
    if not stamp:
        return int(datetime.now(UTC).timestamp() * 1000)
    dt = datetime.fromisoformat(stamp)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return int(dt.timestamp() * 1000)


def junit_case_to_allure(case: ET.Element, suite_name: str, start_ms: int, app: str) -> dict:
    """One JUnit testcase (nextest or Vitest) as an Allure result."""
    full_name, title, labels = junit_grouping(case, suite_name, app)
    failure = case.find("failure")
    if failure is None:
        failure = case.find("error")
    status = "passed"
    details: dict[str, str] = {}
    if case.find("skipped") is not None:
        status = "skipped"
    elif failure is not None:
        status = "failed" if failure.tag == "failure" else "broken"
        details = {"message": failure.get("message", ""), "trace": failure.text or ""}
    # JUnit records a run's start and each test's length, not each test's start.
    duration_ms = int(float(case.get("time", "0")) * 1000)
    history_id = hashlib.md5(full_name.encode(), usedforsecurity=False).hexdigest()
    return {
        "uuid": str(uuid.uuid4()),
        "historyId": history_id,
        "testCaseId": history_id,
        "name": title,
        "fullName": full_name,
        "status": status,
        "statusDetails": details,
        "stage": "finished",
        "start": start_ms,
        "stop": start_ms + duration_ms,
        "labels": labels,
    }


def parse_junit_xml(path: Path) -> ET.Element:
    """Parses a local CI-generated JUnit XML file, using defusedxml when installed and refusing
    DTD/entity declarations on stdlib-only runners."""
    raw = path.read_text(encoding="utf-8")
    upper = raw.upper()
    if "<!DOCTYPE" in upper or "<!ENTITY" in upper:
        raise ValueError(f"refusing XML with DTD or ENTITY declarations: {path}")
    try:
        from defusedxml import ElementTree as safe_et  # type: ignore[import-not-found]
    except ImportError:
        # Standard-library-only CI runner; local JUnit XML only and DTD/ENTITY rejected above.
        return ET.fromstring(raw)  # nosemgrep: python.lang.security.use-defused-xml-parse,python.lang.security.use-defused-xml-parse.use-defused-xml-parse
    return safe_et.fromstring(raw)


def junit_to_allure(junit: Path, out_dir: Path, app: str) -> int:
    """Writes one Allure result file per JUnit testcase from a file or directory; returns how many."""
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(junit.rglob("*.xml")) if junit.is_dir() else [junit]
    count = 0
    for path in files:
        root = parse_junit_xml(path)
        for suite in root.iter("testsuite"):
            start_ms = timestamp_ms(suite.get("timestamp") or root.get("timestamp"))
            for case in suite.iter("testcase"):
                result = junit_case_to_allure(case, suite.get("name", ""), start_ms, app)
                (out_dir / f"{result['uuid']}-result.json").write_text(json.dumps(result))
                count += 1
    return count


def final_statuses(results_dirs: list[Path]) -> Counter:
    """Each test's last attempt, counted as passed, failed or skipped. A retried test is one
    test: the attempt that finished last decides it, as the report shows it."""
    latest: dict[str, tuple[int, str]] = {}
    for results_dir in results_dirs:
        for path in results_dir.glob("*-result.json"):
            result = json.loads(path.read_text())
            key = result.get("historyId") or result.get("fullName") or path.name
            stop = int(result.get("stop") or 0)
            if key not in latest or stop >= latest[key][0]:
                latest[key] = (stop, BADGE_BUCKET.get(result.get("status", ""), "skipped"))
    return Counter(bucket for _, bucket in latest.values())


def badge_json(counts: Counter) -> dict:
    """The shields.io endpoint body: "4,812 passed", or "4,809 passed · 3 failed" in red."""
    message = f"{counts['passed']:,} passed"
    if counts["failed"]:
        message += f" · {counts['failed']:,} failed"
    colour = BADGE_RED if counts["failed"] else BADGE_GREEN
    return {"schemaVersion": 1, "label": "tests", "message": message, "color": colour}


# The report's CSS variables (Allure 3 Awesome UI) mapped to the website colours
# (website/src/styles/global.scss, packages/design-system/src/theme/figma-varspec.json).
# Dark is the app's neutral greys, never navy.
THEMES = {
    "light": {
        "--color-bg-canvas": "#f3f5f9",
        "--color-bg-primary": "#ffffff",
        "--color-bg-secondary": "#f3f5f9",
        "--color-bg-raised": "#ffffff",
        "--color-bg-neutral": "#dde2ea",
        "--color-text-primary": "#0b1220",
        "--color-text-secondary": "#3c4657",
        "--color-text-muted": "#5d677a",
        "--color-border-subtle": "#dde2ea",
        "--color-border-default": "#dde2ea",
        "--color-border-medium": "#dde2ea",
        "--color-border-control": "#c3cad6",
        "--color-border-strong": "#5d677a",
        "--color-focus-ring": "#0f62fe",
        "--color-link-text": "#0043ce",
        "--color-link-text-hover": "#0043ce",
        "--color-link-text-active": "#002d9c",
        "--color-intent-primary-bg": "#0f62fe",
        "--color-intent-primary-bg-hover": "#0043ce",
        "--color-intent-primary-bg-active": "#002d9c",
        "--color-intent-primary-text": "#0043ce",
        "--color-intent-primary-on-bg": "#ffffff",
        "--color-nav-item-bg-active": "rgb(15 98 254 / 12%)",
        "--color-nav-item-bg-active-hover": "rgb(15 98 254 / 18%)",
        "--color-nav-item-text-active": "#0043ce",
        "--color-nav-item-icon-active": "#0043ce",
        "--color-status-passed-bg": "#42be65",
        "--color-status-passed-on-bg": "#0b1220",
        "--color-status-passed-text": "#198038",
        "--color-status-passed-border": "#42be65",
        "--color-status-passed-chart": "#42be65",
        "--color-status-passed-chart-fill": "#42be65",
        "--color-status-passed-bg-subtle": "rgb(66 190 101 / 14%)",
        "--color-status-failed-bg": "#da1e28",
        "--color-status-failed-on-bg": "#ffffff",
        "--color-status-failed-text": "#da1e28",
        "--color-status-failed-border": "#da1e28",
        "--color-status-failed-chart": "#da1e28",
        "--color-status-failed-chart-fill": "#da1e28",
        "--color-status-failed-bg-subtle": "rgb(218 30 40 / 10%)",
    },
    "dark": {
        "--color-bg-canvas": "#111315",
        "--color-bg-primary": "#17191c",
        "--color-bg-secondary": "#1c1f23",
        "--color-bg-raised": "#24272c",
        "--color-bg-neutral": "#30343a",
        "--color-text-primary": "#e6e8eb",
        "--color-text-secondary": "#a9afb7",
        "--color-text-muted": "#a9afb7",
        "--color-border-subtle": "#30343a",
        "--color-border-default": "#30343a",
        "--color-border-medium": "#30343a",
        "--color-border-control": "#4a4f57",
        "--color-border-strong": "#a9afb7",
        "--color-focus-ring": "#78a9ff",
        "--color-link-text": "#78a9ff",
        "--color-link-text-hover": "#78a9ff",
        "--color-link-text-active": "#a6c8ff",
        "--color-intent-primary-bg": "#0f62fe",
        "--color-intent-primary-bg-hover": "#0043ce",
        "--color-intent-primary-bg-active": "#002d9c",
        "--color-intent-primary-text": "#78a9ff",
        "--color-intent-primary-on-bg": "#ffffff",
        "--color-nav-item-bg-active": "rgb(120 169 255 / 16%)",
        "--color-nav-item-bg-active-hover": "rgb(120 169 255 / 22%)",
        "--color-nav-item-text-active": "#78a9ff",
        "--color-nav-item-icon-active": "#78a9ff",
        "--color-status-passed-bg": "#42be65",
        "--color-status-passed-on-bg": "#111315",
        "--color-status-passed-text": "#42be65",
        "--color-status-passed-border": "#42be65",
        "--color-status-passed-chart": "#42be65",
        "--color-status-passed-chart-fill": "#42be65",
        "--color-status-passed-bg-subtle": "rgb(66 190 101 / 16%)",
        "--color-status-failed-bg": "#da1e28",
        "--color-status-failed-on-bg": "#ffffff",
        "--color-status-failed-text": "#ff8389",
        "--color-status-failed-border": "#ff8389",
        "--color-status-failed-chart": "#ff8389",
        "--color-status-failed-chart-fill": "#da1e28",
        "--color-status-failed-bg-subtle": "rgb(218 30 40 / 18%)",
    },
}

# Text and the surfaces it sits on, per theme: each pair must reach 4.5:1 (WCAG 2.2 AA).
CONTRAST_PAIRS = [
    ("--color-text-primary", "--color-bg-primary"),
    ("--color-text-secondary", "--color-bg-primary"),
    ("--color-text-muted", "--color-bg-canvas"),
    ("--color-text-muted", "--color-bg-secondary"),
    ("--color-link-text", "--color-bg-primary"),
    ("--color-link-text", "--color-bg-canvas"),
    ("--color-intent-primary-on-bg", "--color-intent-primary-bg"),
    ("--color-status-passed-text", "--color-bg-primary"),
    ("--color-status-passed-on-bg", "--color-status-passed-bg"),
    ("--color-status-failed-text", "--color-bg-primary"),
    ("--color-status-failed-on-bg", "--color-status-failed-bg"),
]

SHARED_VARS = {
    "--font-family": '"IBM Plex Sans", system-ui, sans-serif',
    "--font-family-mono": '"IBM Plex Mono", ui-monospace, monospace',
    # Carbon's sharp corners; only circles (status dots) keep their shape.
    **{f"--radius-{size}": "0" for size in ("0-25", "0-5", "1", "1-5", "2", "pill")},
}

FONTS_URL = (
    "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500"
    "&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap"
)
# The report loads Google Analytics from its page template; a public MedBrains page does not.
ANALYTICS = re.compile(r"<script async src=\"https://www\.googletagmanager\.com/.*?</script>\s*"
                       r"<script>.*?gtag\('config'.*?</script>", re.S)


def relative_luminance(hex_colour: str) -> float:
    """WCAG relative luminance of a #rrggbb colour."""
    channels = [int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(fg: str, bg: str) -> float:
    """WCAG contrast ratio of two #rrggbb colours."""
    lighter, darker = sorted((relative_luminance(fg), relative_luminance(bg)), reverse=True)
    return (lighter + 0.05) / (darker + 0.05)


def theme_css() -> str:
    """The stylesheet: variables per theme under the report's own selectors (raised by `html`
    so they win over the bundled ones), sharp corners on its fixed-radius parts, the bar."""
    def block(selector: str, values: dict[str, str]) -> str:
        """One CSS rule of custom properties."""
        body = "".join(f"{name}:{value};" for name, value in values.items())
        return f"{selector}{{{body}}}"

    return "\n".join(
        [
            block("html:root", SHARED_VARS),
            block("html:root:not([data-theme=dark])", THEMES["light"] | {"--mb-bar-bg": "#ffffff"}),
            block("html:root[data-theme=dark]", THEMES["dark"] | {"--mb-bar-bg": "#17191c"}),
            '[class*="report-logo"],[class*="menu"],[class*="card"],button,input{border-radius:0!important}',
            ".mb-bar{display:flex;gap:16px;align-items:center;justify-content:flex-end;"
            "padding:8px 16px;font:14px/20px var(--font-family);background:var(--mb-bar-bg);"
            "border-bottom:1px solid var(--color-border-default)}",
            ".mb-bar a{color:var(--color-link-text);text-decoration:underline;min-height:24px;"
            "display:inline-flex;align-items:center}",
            ".mb-bar a:focus-visible{outline:2px solid var(--color-focus-ring);outline-offset:2px}",
        ]
    )


def theme_report(report_dir: Path) -> None:
    """Gives a generated report the MedBrains look: stylesheet, fonts, logo, a bar with the
    docs and source links, and no analytics tag."""
    index = report_dir / "index.html"
    html = ANALYTICS.sub("", index.read_text())
    if "googletagmanager" in html:
        raise SystemExit("the report's analytics tag changed shape; update ANALYTICS")
    (report_dir / "medbrains.css").write_text(theme_css())
    shutil.copy(LOGO, report_dir / "medbrains-mark.svg")
    head = (
        f'<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
        f'<link rel="stylesheet" href="{FONTS_URL}">'
        '<link rel="stylesheet" href="medbrains.css">'
    )
    bar = (
        '<nav class="mb-bar" aria-label="MedBrains">'
        f'<a href="{DOCS_URL}">Docs</a><a href="{SOURCE_URL}">Source code</a></nav>'
    )
    html = html.replace("</head>", head + "</head>", 1).replace("<body>", "<body>" + bar, 1)
    index.write_text(html)


def self_test() -> None:
    """Checks labelling, attachment slimming, the JUnit conversion, the badge and the theme's contrast."""
    playwright = {"labels": [{"name": "parentSuite", "value": "journeys"},
                             {"name": "suite", "value": "journeys/pharmacy-dispense.spec.ts"},
                             {"name": "feature", "value": "dispensing"}]}
    got = labels_of(fill_labels(playwright, "web"))
    assert got["epic"] == "web" and got["feature"] == "dispensing", got
    assert got["story"] == "pharmacy-dispense", got
    vitest = {"labels": [{"name": "parentSuite", "value": "Health intelligence"},
                         {"name": "package", "value": "@medbrains/web.src.pages.health-intel.test.tsx"}]}
    got = labels_of(fill_labels(vitest, "web"))
    assert got["feature"] == "health" and got["story"] == "Health intelligence", got

    with tempfile.TemporaryDirectory() as tmp:
        video = Path(tmp) / "v-attachment.webm"
        video.write_text("x")
        result = {"attachments": [{"type": "video/webm", "source": video.name},
                                  {"type": "image/png", "source": "shot.png"}],
                  "steps": [{"attachments": [{"type": "video/webm", "source": "gone.webm"}]}]}
        drop_heavy_attachments(result, Path(tmp))
        assert not video.exists() and [a["type"] for a in result["attachments"]] == ["image/png"]
        assert result["steps"][0]["attachments"] == []

    with tempfile.TemporaryDirectory() as tmp:
        junit = Path(tmp) / "junit.xml"
        junit.write_text(
            '<testsuites><testsuite name="medbrains-pharmacy::dispense" timestamp="2026-11-14T02:00:00Z">'
            '<testcase name="tests::refuses_schedule_x" classname="medbrains-pharmacy::dispense" time="0.5"/>'
            '<testcase name="ok" classname="medbrains-pharmacy::dispense" time="0.1">'
            '<failure message="boom">trace</failure></testcase>'
            '<testcase name="later" classname="medbrains-pharmacy::dispense"><skipped/></testcase>'
            "</testsuite></testsuites>"
        )
        out = Path(tmp) / "rust"
        assert junit_to_allure(junit, out, "server") == 3
        results = [json.loads(p.read_text()) for p in out.glob("*-result.json")]
        first = next(r for r in results if r["name"] == "refuses_schedule_x")
        assert labels_of(first)["feature"] == "pharmacy" and labels_of(first)["story"] == "tests"
        assert first["start"] == 1_794_621_600_000 and first["stop"] == first["start"] + 500, first
        vitest = Path(tmp) / "vitest.xml"
        vitest.write_text(
            '<testsuites><testsuite name="src/pages/pharmacy-queue.test.tsx">'
            '<testcase classname="src/pages/pharmacy-queue.test.tsx" '
            'name="Pharmacy queue &gt; shows an outage, not an empty queue" time="0.2"/>'
            "</testsuite></testsuites>"
        )
        web = Path(tmp) / "web"
        assert junit_to_allure(vitest, web, "web") == 1
        only = json.loads(next(web.glob("*-result.json")).read_text())
        assert only["name"] == "shows an outage, not an empty queue", only
        assert labels_of(only)["epic"] == "web"
        assert labels_of(only)["feature"] == "pharmacy" and labels_of(only)["story"] == "Pharmacy queue"
        assert final_statuses([out]) == Counter(passed=1, failed=1, skipped=1)
        # A retry that passed counts once, as passed.
        retry = Path(tmp) / "retry"
        retry.mkdir()
        for n, (stop, status) in enumerate([(1, "failed"), (2, "passed")]):
            (retry / f"{n}-result.json").write_text(
                json.dumps({"historyId": "h", "status": status, "stop": stop}))
        assert final_statuses([retry]) == Counter(passed=1)

    assert badge_json(Counter(passed=4812)) == {
        "schemaVersion": 1, "label": "tests", "message": "4,812 passed", "color": BADGE_GREEN}
    assert badge_json(Counter(passed=4809, failed=3))["message"] == "4,809 passed · 3 failed"
    assert badge_json(Counter(passed=1, failed=1))["color"] == BADGE_RED

    for theme, values in THEMES.items():
        for fg, bg in CONTRAST_PAIRS:
            ratio = contrast(values[fg], values[bg])
            assert ratio >= 4.5, f"{theme}: {fg} on {bg} is {ratio:.2f}:1, below 4.5:1"

    sample = ('<head></head><body><script async src="https://www.googletagmanager.com/gtag/js?id=G-1">'
              "</script>\n    <script>\n gtag('config', 'G-1', {});\n    </script>\n</body>")
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "index.html").write_text(sample)
        theme_report(Path(tmp))
        html = (Path(tmp) / "index.html").read_text()
        assert "googletagmanager" not in html and "medbrains.css" in html and "Source code" in html
    self_test_surfaces()
    print("test_report.py self-test: ok")


def self_test_surfaces() -> None:
    """Checks Android/iOS JUnit conversion and incremental history snapshot/hydrate."""
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp)
        (p / "a.xml").write_text('<testsuite name="com.medbrains.kit.T"><testcase classname="com.medbrains.kit.T" name="ok" time="0.1"/></testsuite>')
        assert junit_to_allure(p, p / "a_out", "android") == 1
        assert labels_of(json.loads(next((p / "a_out").glob("*-result.json")).read_text()))["language"] == "kotlin"
        (p / "i.xml").write_text('<testsuites><testsuite name="R"><testcase classname="MedBrainsKitTests.S" name="testOk" time="0.1"/></testsuite></testsuites>')
        assert junit_to_allure(p / "i.xml", p / "i_out", "ios") == 1
        assert labels_of(json.loads(next((p / "i_out").glob("*-result.json")).read_text()))["language"] == "swift"
        (p / "h.jsonl").write_text('{"run":1}\n{"run":2}\n')
        assert snapshot_history(p / "h.jsonl", p / "hist/2026-12/2026-12-11-1.jsonl.gz")
        assert hydrate_history(p / "hist", p / "out.jsonl", 5) == 1
        assert (p / "out.jsonl").read_text().strip() == '{"run":2}'


def hydrate_history(history_dir: Path, out_jsonl: Path, max_runs: int = 15) -> int:
    """Decompresses the newest `max_runs` `**/*.jsonl.gz` snapshots into one JSONL file."""
    if not history_dir.is_dir() or max_runs <= 0:
        return 0
    files = sorted(
        history_dir.rglob("*.jsonl.gz"),
        key=lambda p: p.relative_to(history_dir).as_posix(),
    )[-max_runs:]
    if not files:
        return 0
    lines: list[bytes] = []
    for path in files:
        with gzip.open(path, "rb") as gz:
            lines.extend(line + b"\n" for line in gz.read().splitlines() if line.strip())
    kept = lines[-max_runs:]
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    out_jsonl.write_bytes(b"".join(kept))
    return len(kept)


def snapshot_history(in_jsonl: Path, out_gz: Path) -> bool:
    """Writes the newest non-empty line of `in_jsonl` deterministically gzipped to `out_gz`."""
    if not in_jsonl.exists():
        return False
    lines = [line for line in in_jsonl.read_bytes().splitlines() if line.strip()]
    if not lines:
        return False
    out_gz.parent.mkdir(parents=True, exist_ok=True)
    with out_gz.open("wb") as raw_out, gzip.GzipFile(filename="", mode="wb", fileobj=raw_out, mtime=0) as gz:
        gz.write(lines[-1] + b"\n")
    return True


def main(argv: list[str]) -> int:
    """Runs one subcommand; see the module docstring."""
    match argv:
        case ["--self-test"]:
            self_test()
        case ["label", results_dir, app]:
            print(f"labelled {label_dir(Path(results_dir), app)} results in {results_dir}")
        case ["junit", junit, out_dir, app] if app in JUNIT_APPS:
            print(f"converted {junit_to_allure(Path(junit), Path(out_dir), app)} {app} tests")
        case ["badge", out, *dirs] if dirs:
            body = badge_json(final_statuses([Path(d) for d in dirs]))
            Path(out).write_text(json.dumps(body))
            print(body["message"])
        case ["hydrate-history", history_dir, out_jsonl, *rest] if len(rest) <= 1:
            max_runs = int(rest[0]) if rest else 15
            print(f"hydrated {hydrate_history(Path(history_dir), Path(out_jsonl), max_runs)} run(s)")
        case ["snapshot-history", in_jsonl, out_gz]:
            ok = snapshot_history(Path(in_jsonl), Path(out_gz))
            print(f"snapshotted {out_gz}" if ok else "no history line to snapshot")
        case ["theme", report_dir]:
            theme_report(Path(report_dir))
        case _:
            print(__doc__, file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
