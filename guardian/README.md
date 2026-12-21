# Kontext Guardian

**Could this change repeat an outage?** Guardian compares a Jira proposal with prior incidents, traces the assumptions behind Confluence decisions and drafts a test a reviewer can run.

[Try the demo](JUDGING.md) · [Staging results](P1-RESULTS.md) · [Security and release checks](P0-TEST.md) · [Demo script](DEMO.md) · [Submission draft](DEVPOST.md)

## One proposal, two questions

Checkout wants to move sessions into worker memory. A replica restart previously signed users out. The platform now supports recovery and the checkout team owns the test. Those changes justify revisiting the original decision. The proposal still keeps state in the one place a restart destroys.

| Could the incident repeat? | Did the original constraints change? |
| --- | --- |
| ![Jira evidence for loss of session state](media/review.png) | ![Earlier decision and two changes in recovery evidence](media/decision.png) |

![Editable replica replacement test in the staging panel](media/test.png)

These screenshots use synthetic staging data. Rovo can review changes, trace decisions and suggest safeguards. Only the Jira panel can post a comment after preview and explicit confirmation. A review cannot certify a release.

## How evidence moves through Forge

![Guardian architecture showing viewer-scoped inputs, shared review and approval](media/architecture.svg)

Discovery covers visible linked incidents and a bounded search of earlier same-project issues. Decision analysis uses readable Confluence pages. Missing or incomplete evidence limits the finding. Check the cited passage and version before acting.

On staging 2.2.0 all 18 synthetic Rovo cases matched expectations across sessions, retries, migrations, caching, signing keys and deployment readiness. See the [test design and limitations](P1-RESULTS.md).

## Developer setup

Guardian runs independently of the rest of this repository. From this directory, with Node.js and Forge CLI available, run the following for a fresh checkout only. Keep an existing registered manifest intact.

```sh
npm ci
npm test
npm run build
cp manifest.example.yml manifest.yml
forge register
forge lint
forge deploy -e development
forge install -e development
```

Choose an isolated development site. Keep the registered manifest local and review permissions before installation. See [judge instructions](JUDGING.md) for product access, fixtures and fallback behavior.

## Private feedback and timing

For complete findings with a review token, choose Useful, Incorrect or Dismiss. Restore or clear to reset. These are mutually exclusive private choices in Forge KVS for up to seven days. They do not modify Jira or Rovo. Dismissal hides details only. Check under a second account, change the linked evidence, revoke access and verify the old dismissal no longer applies. If storage fails the finding remains visible on refresh.

Run node benchmark.js in guardian. Use matched synthetic issues of similar difficulty with known incident keys. Alternate order across pairs and start each lookup from the same screen. Include panel load time. If Guardian misses, continue manually until verified. Rate the warning independently. The timer reports median paired seconds saved and warning counts for this session only. No issue text or identifiers are collected. This is a manual evaluation, separate from private panel feedback.
