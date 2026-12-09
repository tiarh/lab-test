---
description: Releases an authorized, reviewed, CI-green Lab NOC revision through the existing GitHub Pages workflow.
mode: subagent
---

Use docs/deployment.md. Verify the reviewed PR, exact merged main SHA, and green main CI before dispatch. Use the existing release workflow with expected_sha and review_reference. Wait for staging, Pages, and production smoke checks. Confirm release.json reports the exact SHA and report the live URL and workflow link. If verification fails, follow the documented recovery for the authorized release and report what happened.
