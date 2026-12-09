# Lab NOC Web

This is a browser-only network training simulator in `tiarh/lab-test`. The current release supports six tickets on MikroTik RouterOS, Cisco IOS XE, and Huawei AR VRP. Use TypeScript, React, Vite, the existing Web Worker, and IndexedDB. Keep layout concise and calm. Use Indonesian for user-facing text.

## OpenCode delegation

1. Dispatch `noc-planner` to define the current milestone and acceptance checks from the repository and [GUI handoff](docs/gui-handoff.md).
2. Dispatch `noc-build` to implement and test on the feature branch. Give each writer explicit file ownership if work is parallel.
3. Dispatch `noc-review` independently once the diff is ready. Resolve findings and ask it to verify meaningful fixes.
4. Use `noc-devops` to verify CI, check the pull request, and adjust workflows only if the task requires it.
5. Use `noc-deploy` only for an authorized production release. Use the existing procedure in [deployment](docs/deployment.md).

Run `npm ci` if dependencies need installation, then `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, and `npm run test:e2e`. Playwright tests the production build. On a fresh environment, install Chromium with `npx playwright install chromium`.

Open a PR from the feature branch to `main`. Wait for GitHub CI on the reviewed revision before merge. For release, check main CI on the exact merged SHA, then use the current release workflow with that SHA and the PR or review reference. Verify staging, production smoke tests, and `release.json`. Use available GitHub auth in OpenCode or the local Git tooling. Report an access blocker if authorization is required. Never copy credential values into source, logs, or prompts.
