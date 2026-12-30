E2E Testing (Playwright)

Overview
- Headless E2E verifies the learn module page emits /events/track beacons and (optionally) that HubSpot contact properties update when authenticated.

Local Run
- Prereqs: Node 22+, Chrome dependencies.
- Env (examples):
  - HUBSPOT_TEST_USERNAME=you@example.com
  - HUBSPOT_TEST_PASSWORD=********
  - HUBSPOT_API_TOKEN=pat-na1-… (Project App distribution token; must include crm.objects.contacts.read)
- Commands:
  - npx playwright install --with-deps chromium
  - npm run test:e2e

GitHub Actions
- Workflow: .github/workflows/e2e.yml
- The legacy browser matrix and `.github/workflows/api-smoke-tests.yml` run only on explicit manual dispatch from main with `confirm_live` selected. Other refs or leaving confirmation off skip the jobs. A skip provides no evidence.
- These integrations can update test records, send analytics and notify configured channels. Review the destination and obtain authorization for the test environment before dispatch. Do not use a live suite as a routine PR check.
- `nightly-auth-mvp.yml` and `shadow-live-nightly.yml` cover different journeys. They do not establish that the legacy matrix or API suite ran.
- Matrix Strategy: Tests run in parallel across 3 modules:
  - Accessing the Hedgehog Virtual Lab with Google Cloud
  - Deploying the Virtual Lab on AWS
  - Kubernetes Networking Fundamentals
- Secrets used:
  - HUBSPOT_TEST_USERNAME, HUBSPOT_TEST_PASSWORD (required)
  - HUBSPOT_API_TOKEN (optional; enables CRM property check)
  - SLACK_WEBHOOK_URL / TEAMS_WEBHOOK_URL (optional; notify on failure)
- Artifact: playwright-report-{run_id}-{job_index} (HTML report, traces, screenshots, video on failure).

Module URL Override
- Default: Matrix runs across 3 predefined module URLs.
- Override: set MODULE_URL env locally or use workflow_dispatch input in Actions to test a specific module.

Pull request coverage

The PR smoke job in `e2e-smoke.yml` runs the shadow-deterministic project. It substitutes selected application scripts and API responses but still uses shared test state. Check for overlapping runs when a completion indicator is unexpectedly missing. Preserve the failed run and compare the same revision in isolation.

Do not require the manual `e2e` job on pull requests. If selecting a required browser check, verify the PR smoke job's actual status name and coverage first.

Notes
- Site uses navigator.sendBeacon; test inspects page.on('request') to assert POSTs to /events/track.
- If CSP blocks inline JS, ensure module-page.html loads external progress.js and that constants.json is published.
