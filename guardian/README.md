# Kontext Guardian

[Staging benchmark and reliability results](P1-RESULTS.md)

Development candidate. See [P0 combined verification](P0-TEST.md) for the deployment and test plan. Jira comments require a confirmed preview. Rovo is read-only. Run npm ci, npm test and npm run build from guardian.
For a fresh checkout, copy manifest.example.yml to manifest.yml. Keep the registered manifest local. Before deploying, register a unique app ID with forge register, run forge lint and verify permissions on an isolated Jira development site. Do not commit credentials.
No external model, database or poller is required.

Create an incident with these two plain paragraphs in its Jira description:

    Failure: session loss on replica replacement
    Cause: process-local sessions

Link the incident directly to a proposal with these paragraphs:

    Component: sessions
    Session storage: process-local

Open the panel or ask Guardian to review the proposal key. Expect Possible repeat.
Replace process-local with shared persistent and review again. Expect Condition addressed.
Change sessions to images. Expect Outside scope.
Structured fields and free-text proposals are supported. Forge AI handles prose and decision comparison.
Guardian checks visible direct links and earlier same-project incidents. Confluence compares linked and issue-key-referencing pages under the viewer’s permissions.
No match is limited to visible structured incidents. Verify links and access under two accounts before distribution.


## P1 feedback and timed comparison
For complete findings with a review token, choose Useful, Incorrect or Dismiss. Restore or clear to reset. These are mutually exclusive private choices in Forge KVS for up to seven days. They do not modify Jira or Rovo. Dismissal hides details only. Check under a second account, change the linked evidence, revoke access and verify the old dismissal no longer applies. If storage fails the finding remains visible on refresh.

Run node benchmark.js in guardian. Use matched synthetic issues of similar difficulty with known incident keys. Alternate order across pairs and start each lookup from the same screen. Include panel load time. If Guardian misses, continue manually until verified. Rate the warning independently. The timer reports median paired seconds saved and warning counts for this session only. No issue text or identifiers are collected. This is a manual evaluation, separate from private panel feedback.
