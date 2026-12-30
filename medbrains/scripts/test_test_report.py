#!/usr/bin/env python3
"""Unit tests for medbrains/scripts/test_report.py all-surface & incremental history helpers."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_report  # noqa: E402


class TestReportAllSurfaces(unittest.TestCase):
    """Covers local Playwright, website, Android, iOS, XML safety, and incremental history."""

    def test_fill_labels_local_playwright_and_website(self) -> None:
        """Handles suiteTitle:false package labels and website epic grouping."""
        web_lbl = test_report.labels_of(
            test_report.fill_labels({"labels": [{"name": "package", "value": "mock/patient-row-opens.spec.ts"}]}, "web")
        )
        self.assertEqual((web_lbl["epic"], web_lbl["feature"], web_lbl["story"]), ("web", "patient", "patient-row-opens"))
        site_lbl = test_report.labels_of(
            test_report.fill_labels({"labels": [{"name": "package", "value": "journeys.spec.ts"}, {"name": "subSuite", "value": "Marketing"}]}, "website")
        )
        self.assertEqual((site_lbl["epic"], site_lbl["feature"], site_lbl["story"]), ("website", "journeys", "Marketing"))

    def test_junit_android_dir_and_ios_xunit(self) -> None:
        """Converts Android Gradle XML dirs and iOS SwiftPM xUnit XML with platform labels."""
        with tempfile.TemporaryDirectory() as tmp:
            a_dir = Path(tmp) / "android" / "kit"
            a_dir.mkdir(parents=True)
            (a_dir / "TEST-com.medbrains.kit.HomeDeliveryTest.xml").write_text(
                '<testsuite name="com.medbrains.kit.HomeDeliveryTest" timestamp="2026-12-11T06:00:00">'
                '<testcase classname="com.medbrains.kit.HomeDeliveryTest" name="tracksPendingDrop" time="0.015"/>'
                '<testcase classname="com.medbrains.kit.HomeDeliveryTest" name="rejectsBlank" time="0.005">'
                '<failure message="bad">AssertionError</failure></testcase></testsuite>'
            )
            (a_dir / "TEST-com.medbrains.kit.StepUpTest.xml").write_text(
                '<testsuite name="com.medbrains.kit.StepUpTest" timestamp="2026-12-11T06:00:01Z">'
                '<testcase classname="com.medbrains.kit.StepUpTest" name="parsesChallenge" time="0.01"/></testsuite>'
            )
            a_out = Path(tmp) / "allure-android"
            self.assertEqual(test_report.junit_to_allure(Path(tmp) / "android", a_out, "android"), 3)
            by_name = {r["name"]: r for r in (json.loads(p.read_text()) for p in a_out.glob("*-result.json"))}
            a_lbl = test_report.labels_of(by_name["tracksPendingDrop"])
            self.assertEqual((a_lbl["epic"], a_lbl["feature"], a_lbl["story"], a_lbl["framework"], a_lbl["language"]), ("android", "kit", "HomeDeliveryTest", "junit", "kotlin"))
            self.assertEqual(test_report.final_statuses([a_out]), Counter(passed=2, failed=1))

            ios_xml = Path(tmp) / "ios-junit.xml"
            ios_xml.write_text(
                '<testsuites><testsuite name="TestResults" tests="1">'
                '<testcase classname="MedBrainsKitTests.AbhaRulesTests" name="testVerhoeff" time="0.12"/>'
                "</testsuite></testsuites>"
            )
            i_out = Path(tmp) / "allure-ios"
            self.assertEqual(test_report.junit_to_allure(ios_xml, i_out, "ios"), 1)
            i_lbl = test_report.labels_of(json.loads(next(i_out.glob("*-result.json")).read_text()))
            self.assertEqual((i_lbl["epic"], i_lbl["feature"], i_lbl["story"], i_lbl["framework"], i_lbl["language"]), ("ios", "MedBrainsKit", "AbhaRulesTests", "xctest", "swift"))

    def test_cli_surfaces_and_xml_dtd_refusal(self) -> None:
        """CLI accepts new surfaces and parse_junit_xml rejects DTD/ENTITY declarations."""
        with tempfile.TemporaryDirectory() as tmp:
            xml = Path(tmp) / "s.xml"
            xml.write_text('<testsuites><testsuite name="s"><testcase classname="MedBrainsKitTests.T" name="ok" time="0.01"/></testsuite></testsuites>')
            for app in ("website", "android", "ios"):
                self.assertEqual(test_report.main(["junit", str(xml), str(Path(tmp) / app), app]), 0)
            bad = Path(tmp) / "xxe.xml"
            bad.write_text('<!DOCTYPE foo [<!ENTITY xxe "boom">]><testsuites/>')
            with self.assertRaises(ValueError):
                test_report.parse_junit_xml(bad)

    def test_incremental_history_snapshot_and_hydrate(self) -> None:
        """snapshot_history writes deterministic gzipped lines; hydrate_history caps newest runs."""
        with tempfile.TemporaryDirectory() as tmp:
            root, out, src = Path(tmp) / "history", Path(tmp) / "hydrated.jsonl", Path(tmp) / "run.jsonl"
            self.assertEqual(test_report.hydrate_history(root, out, 15), 0)
            for i, rel in enumerate(["2026-11/2026-11-30-100.jsonl.gz", "2026-12/2026-12-01-101.jsonl.gz", "2026-12/2026-12-02-102.jsonl.gz"]):
                src.write_text(f'{{"run":{i - 1}}}\n{{"run":{i}}}\n')
                self.assertTrue(test_report.snapshot_history(src, root / rel))
            snap = (root / "2026-12/2026-12-02-102.jsonl.gz").read_bytes()
            self.assertTrue(test_report.snapshot_history(src, root / "2026-12/2026-12-02-102.jsonl.gz"))
            self.assertEqual(snap, (root / "2026-12/2026-12-02-102.jsonl.gz").read_bytes())
            self.assertEqual(test_report.hydrate_history(root, out, max_runs=2), 2)
            self.assertEqual(out.read_text().splitlines(), ['{"run":1}', '{"run":2}'])


if __name__ == "__main__":
    unittest.main()
