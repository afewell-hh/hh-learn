"""Offline checks for the actual review steps. Requires PyYAML, Bash and jq."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml


WORKFLOWS = Path(__file__).resolve().parents[1] / "workflows"


class DispatchTest(unittest.TestCase):
    def test_issue_only(self):
        config = yaml.safe_load((WORKFLOWS / "claude.yml").read_text())
        # PyYAML's default schema reads the unquoted key "on" as True.
        events = config.get("on", config.get(True))
        self.assertEqual(events, {"issue_comment": {"types": ["created"]}})
        job = config["jobs"]["claude"]
        for guard in ("github.event.comment.user.type == 'User'",
                      "!github.event.issue.pull_request", "github.run_attempt == 1",
                      "github.event.issue.state == 'open'", "github.event.comment.author_association",
                      "startsWith(github.event.comment.body, '@claude ')"):
            self.assertIn(guard, job["if"])
        for scope in ["issues", "contents", "pull-requests"]:
            self.assertEqual(job["permissions"][scope], "read")


class ReviewTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        config = yaml.safe_load((WORKFLOWS / "claude-code-review.yml").read_text())
        steps = config["jobs"]["claude-review"]["steps"]
        self.gate = next(step["run"] for step in steps if step.get("id") == "gate")
        self.verify = steps[-1]["run"]
        self.marker = "Claude review for " + "b" * 40
        self.env = dict(PATH=tmp.name + os.pathsep + os.environ["PATH"],
                        GITHUB_REPOSITORY="example/learn", PR="12", BASE_SHA="a"*40,
                        HEAD_SHA="b"*40, MARKER=self.marker, RUNNER_TEMP=tmp.name,
                        GITHUB_STEP_SUMMARY="summary", GITHUB_OUTPUT="result")
        gh = self.root / "gh"
        gh.write_text("""#!/bin/bash
case "$*" in
  "api --paginate repos/example/learn/issues/12/comments?per_page=100") cat comments ;;
  "pr view 12 "*) echo "$CURRENT" ;;
  "api -H Accept: application/vnd.github.diff repos/example/learn/compare/$BASE_SHA...$HEAD_SHA") echo diff ;;
  *) exit 2 ;;
esac
""")
        gh.chmod(0o700)

    def step(self, script, body="", author="claude[bot]", current="b"*40):
        record = {"user": {"login": author}, "body": body, "html_url": "link"}
        (self.root / "comments").write_text("[]\n" + json.dumps([record]))
        return subprocess.run(["bash", "-eo", "pipefail", "-c", script], cwd=self.root,
                              env=dict(self.env, CURRENT=current), capture_output=True, text=True)

    def test_missing_receipt_and_new_head(self):
        old = "Claude review for " + "a"*40 + "\nClean."
        self.assertEqual(self.step(self.gate, old).returncode, 0)
        self.assertEqual((self.root / "result").read_text().strip(), "needed=true")
        for body, author in [("", "claude[bot]"), (old, "claude[bot]"),
                             (self.marker + "\n  ", "claude[bot]"),
                             (self.marker + "\nClean.", "somebody")]:
            self.assertNotEqual(self.step(self.verify, body, author).returncode, 0)
        self.assertEqual(self.step(self.verify, self.marker + "\nChecked both files.").returncode, 0)

    def test_same_head_already_reviewed(self):
        self.assertEqual(self.step(self.gate, self.marker + "\nClean.").returncode, 0)
        self.assertIn("Already reviewed", (self.root / "summary").read_text())
        self.assertFalse((self.root / "result").exists())

    def test_superseded_head(self):
        self.assertEqual(self.step(self.gate, current="c"*40).returncode, 0)
        self.assertIn("Superseded", (self.root / "summary").read_text())
        self.assertFalse((self.root / "result").exists())


if __name__ == "__main__":
    unittest.main()
