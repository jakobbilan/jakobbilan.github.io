"""On GitHub, each page check's result goes onto the run's summary page, and a failure also becomes an annotation
there, so both can be read without signing in (GitHub's full logs need a login)."""

import os

_results = []


def _escape(text, in_title=False):
    text = str(text).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    return text.replace(":", "%3A").replace(",", "%2C") if in_title else text


def pytest_runtest_logreport(report):
    if report.when == "call" or (report.when == "setup" and not report.passed):
        test = report.nodeid.split("[")[-1].rstrip("]") if "[" in report.nodeid else report.nodeid
        why = ""
        if report.failed:
            crash = getattr(report.longrepr, "reprcrash", None)
            why = (crash.message if crash else str(report.longrepr)).strip()
        _results.append((test, report.outcome, why))


def pytest_terminal_summary(terminalreporter):
    if not os.environ.get("GITHUB_ACTIONS"):
        return
    for test, outcome, why in _results:
        if outcome == "failed":
            terminalreporter.write_line(f"::error title={_escape('Page check ' + test, True)}::{_escape(why[:1500])}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        failed = sum(outcome == "failed" for _, outcome, _ in _results)
        lines = ["### Page checks: " + (f"{failed} of {len(_results)} failed" if failed else f"all {len(_results)} passed"), "",
                 "| Page and screen | Result |", "|---|---|"]
        for test, outcome, why in _results:
            mark = {"passed": "✅ passed", "failed": "❌ failed", "skipped": "skipped"}.get(outcome, outcome)
            lines.append(f"| {test} | {mark} |")
        for test, outcome, why in _results:
            if outcome == "failed":
                lines += ["", f"**{test}**", "", "```", why[:3000], "```"]
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write("\n".join(lines) + "\n")
