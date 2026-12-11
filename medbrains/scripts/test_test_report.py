#!/usr/bin/env python3
"""Unit tests for medbrains/scripts/test_report.py all-surface Allure helpers."""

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
    """Covers website, Android, iOS, and local Playwright suiteTitle:false handling."""

    def test_fill_labels_playwright_suite_title_false_uses_package_path(self) -> None:
        """Local Playwright with suiteTitle:false emits package without suite."""
        result = {"labels": [{"name": "package", "value": "mock/patient-row-opens.spec.ts"}]}
        labels = test_report.labels_of(test_report.fill_labels(result, "web"))
        self.assertEqual(labels["epic"], "web")
        self.assertEqual(labels["feature"], "patient")
        self.assertEqual(labels["story"], "patient-row-opens")

    def test_fill_labels_website_playwright_surface(self) -> None:
        """Website Playwright results group under epic=website."""
        result = {
            "labels": [
                {"name": "package", "value": "journeys.spec.ts"},
                {"name": "subSuite", "value": "Marketing homepage"},
            ]
        }
        labels = test_report.labels_of(test_report.fill_labels(result, "website"))
        self.assertEqual(labels["epic"], "website")
        self.assertEqual(labels["feature"], "journeys")
        self.assertEqual(labels["story"], "Marketing homepage")

    def test_junit_android_directory_multiple_files(self) -> None:
        """Android Gradle JUnit XML files across modules convert into epic=android."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "android-junit"
            (root / "kit").mkdir(parents=True)
            (root / "kit" / "TEST-com.medbrains.kit.HomeDeliveryTest.xml").write_text(
                '<testsuite name="com.medbrains.kit.HomeDeliveryTest" '
                'timestamp="2026-12-11T06:00:00">'
                '<testcase classname="com.medbrains.kit.HomeDeliveryTest" '
                'name="tracksPendingDrop" time="0.015"/>'
                '<testcase classname="com.medbrains.kit.HomeDeliveryTest" '
                'name="rejectsBlankAddress" time="0.005">'
                '<failure message="expected false">AssertionError</failure></testcase>'
                "</testsuite>"
            )
            (root / "kit" / "TEST-com.medbrains.kit.StepUpTest.xml").write_text(
                '<testsuite name="com.medbrains.kit.StepUpTest" timestamp="2026-12-11T06:00:01Z">'
                '<testcase classname="com.medbrains.kit.StepUpTest" '
                'name="parsesChallenge" time="0.01"/>'
                "</testsuite>"
            )
            out = Path(tmp) / "allure-android"
            self.assertEqual(test_report.junit_to_allure(root, out, "android"), 3)
            results = [json.loads(p.read_text()) for p in out.glob("*-result.json")]
            by_name = {r["name"]: r for r in results}
            lbl = test_report.labels_of(by_name["tracksPendingDrop"])
            self.assertEqual(lbl["epic"], "android")
            self.assertEqual(lbl["feature"], "kit")
            self.assertEqual(lbl["story"], "HomeDeliveryTest")
            self.assertEqual(lbl["framework"], "junit")
            self.assertEqual(lbl["language"], "kotlin")
            self.assertEqual(by_name["rejectsBlankAddress"]["status"], "failed")
            self.assertEqual(test_report.final_statuses([out]), Counter(passed=2, failed=1))

    def test_junit_ios_xctest_xunit_output(self) -> None:
        """iOS SwiftPM xUnit XML converts into epic=ios with XCTest/Swift labels."""
        with tempfile.TemporaryDirectory() as tmp:
            xml = Path(tmp) / "ios-junit.xml"
            xml.write_text(
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<testsuites><testsuite name="TestResults" errors="0" tests="2" failures="0">'
                '<testcase classname="MedBrainsKitTests.AbhaRulesTests" '
                'name="testVerhoeffCatchesEveryOneDigitSlip" time="0.12"/>'
                '<testcase classname="MedBrainsKitTests.StorefrontTests" '
                'name="testQuantityStaysInsideTheItemsLimit" time="0.05"/>'
                "</testsuite></testsuites>"
            )
            out = Path(tmp) / "allure-ios"
            self.assertEqual(test_report.junit_to_allure(xml, out, "ios"), 2)
            results = [json.loads(p.read_text()) for p in out.glob("*-result.json")]
            first = next(r for r in results if r["name"] == "testVerhoeffCatchesEveryOneDigitSlip")
            lbl = test_report.labels_of(first)
            self.assertEqual(lbl["epic"], "ios")
            self.assertEqual(lbl["feature"], "MedBrainsKit")
            self.assertEqual(lbl["story"], "AbhaRulesTests")
            self.assertEqual(lbl["framework"], "xctest")
            self.assertEqual(lbl["language"], "swift")

    def test_main_accepts_new_surface_apps(self) -> None:
        """CLI `junit` subcommand accepts website, android, and ios."""
        with tempfile.TemporaryDirectory() as tmp:
            xml = Path(tmp) / "sample.xml"
            xml.write_text(
                '<testsuites><testsuite name="s">'
                '<testcase classname="MedBrainsKitTests.T" name="testOk" time="0.01"/>'
                "</testsuite></testsuites>"
            )
            for app in ("website", "android", "ios"):
                rc = test_report.main(["junit", str(xml), str(Path(tmp) / app), app])
                self.assertEqual(rc, 0)

    def test_parse_junit_xml_refuses_doctype_and_entity(self) -> None:
        """XML files carrying DTD or entity declarations are rejected before parsing."""
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "xxe.xml"
            bad.write_text('<!DOCTYPE foo [<!ENTITY xxe "boom">]><testsuites/>')
            with self.assertRaises(ValueError):
                test_report.parse_junit_xml(bad)

    def test_trim_history_enforces_run_and_byte_caps(self) -> None:
        """trim_history keeps newest runs within max_runs and max_bytes and no-ops if missing."""
        with tempfile.TemporaryDirectory() as tmp:
            missing = Path(tmp) / "none.jsonl"
            self.assertEqual(test_report.trim_history(missing, 10, 1024), 0)
            history = Path(tmp) / "history.jsonl"
            lines = [f'{{"run":{i},"pad":"{"x" * 20}"}}\n' for i in range(6)]
            history.write_text("\n" + "".join(lines) + "\n")
            self.assertEqual(test_report.trim_history(history, max_runs=4, max_bytes=10_000), 4)
            self.assertEqual(history.read_text().splitlines(), [l.strip() for l in lines[2:]])
            two_bytes = len(lines[-1].encode()) * 2
            self.assertEqual(test_report.trim_history(history, max_runs=10, max_bytes=two_bytes), 2)
            self.assertEqual(history.read_text().splitlines(), [l.strip() for l in lines[4:]])
            self.assertLessEqual(history.stat().st_size, two_bytes)


if __name__ == "__main__":
    unittest.main()
