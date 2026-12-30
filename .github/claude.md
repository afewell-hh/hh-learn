# Asking Claude for help in Learn

## Ask on an issue

On an open issue, put `@claude` at the very start of a new comment, then a space and your request. Give a decision, relevant facts, scope, time budget and stop condition.

> @claude Check the beginner catalog copy below against the supplied simulation facts. One five-minute editorial pass. Return a corrected paragraph and one claim that needs a visitor walkthrough. No changes or further dispatch.

Use an authorized account with repository write access. The workflow accepts owner, member and collaborator comments. Assignments, edits, titles, mentions in the middle of a message, PR conversations and workflow reruns do not issue requests. Check the original comment for a substantive reply. A progress message alone is insufficient.

The issue worker gives advice. Include any relevant excerpt and commit ID directly in the request. Shell commands and file changes are disabled. Keep private records, credentials, draft URLs and machine-specific paths out of public issues.

## Check a PR

For a same-repository PR ready for review, opening, marking ready, reopening or pushing a revision schedules a review. Draft and fork PRs need a separate review path. Look at the head commit in the PR's **Commits** tab.

1. Look for a comment from **claude[bot]** whose first line is **Claude review for** followed by that full 40-character commit ID. Inspect its actual findings, coverage and limitations. A check for the marker and a nonempty body cannot assess review quality.
2. Keep Codex's review and any human approvals separate. Never infer an approval from a comment, a skipped job or a green check. Review each new revision on its own evidence.
3. If the head changed, use the result for the new head. For a duplicate event, the run summary links the existing review. If the job reports a missing reply, inspect the log and PR conversation before considering a rerun. A workflow editing its own review configuration can be skipped by the app. Record independent review on the issue and verify the installed workflow on an ordinary PR.

## Local checks

From the repository root with Python 3, PyYAML, Bash and jq installed, run `python3 .github/scripts/test-claude.py -v`. Run `actionlint .github/workflows/claude*.yml` for syntax and expressions. Offline fixtures cover the gates. Verify actual app access and delivery separately on GitHub.
