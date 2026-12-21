# Guardian P1 verification

## Live staging results

The named staging agent reviewed synthetic Jira proposals in three independent chats. Each chat requested one read-only review per issue without providing expected answers. The table records the responses visible in Rovo. Tool calls were not independently counted in server logs.

| Risk family | Active proposal | Revised proposal | Unrelated control |
| --- | --- | --- | --- |
| Sessions | Possible repeat | Condition addressed | Outside scope |
| API retries | Possible repeat | Condition addressed | Outside scope |
| Database migrations | Possible repeat | Condition addressed | Outside scope |
| Cache freshness | Possible repeat | Condition addressed | Outside scope |
| Signing key rotation | Possible repeat | Condition addressed | Outside scope |
| Deployment readiness | Possible repeat | Condition addressed | No match |

On staging 2.2.0, all 18 responses matched the expected class. The twelve active and revised proposals cited their expected historical incident. There were no missed warnings among six active proposals and no false warnings among twelve revised or unrelated proposals. This small, synthetic sample cannot estimate accuracy on unseen projects.

The earlier 2.1.0 agent run had four active examples from two families and twelve revised or unrelated examples. Its sixteen responses matched expectations. A separate Jira panel review incorrectly warned about a column drop gated on draining old readers and verifying rollback. The updated panel showed Condition addressed, quoted the gate, linked the expected incident and displayed Verify before release. A contradictory model output now returns Incomplete for the tested migration sequences. A single successful rerun cannot establish model consistency.

## Reproduce

1. Use the synthetic fixtures described in [the demo plan](P0-TEST.md). Include an earlier incident for each family. Create distinct active and revised issues so both remain available. Avoid editing the fixtures between runs.
2. In the staging agent start a new chat for each group of six. Request review-change separately for each issue. Ask for exact state, category and cited incident keys. Record absent results as Unavailable. Open the migration in the staging panel separately.
3. Record anonymized observations in review-observations.json. Each row contains a unique case name, expected label, observed state and evidence match (yes, no or - for no citation). Keep the deployment and surface separate. Use actual source links to check citations.
4. From guardian run **node score-reviews.js review-observations.json** to rescore saved observations offline. Run **npm test** and **npm run build** to verify the code. The existing benchmark.js measures paired human lookup time separately.

## Reliability and latency

- A seven-run local comparison with six simulated Jira links, 40 ms delay per read and an immediate model stub measured median 288 ms on 3a1b0fb and 96 ms with three concurrent reads. Live model, network and UI latency are excluded.
- Duplicate links are read once during discovery. Batches preserve input order and fail closed on inaccessible sources. Permission checks before actions remain in place.
- Simulated timeouts, HTTP 429 and 503 responses produce retry guidance. An uncertain comment result requires checking Jira before retrying. The panel deadline stops waiting after 25 seconds and cannot cancel a server operation.
- A stale review hides previous excerpts and drafting controls. The panel distinguishes pending Jira and Confluence work, shows draft length, and separates verification reminders from active risks.
