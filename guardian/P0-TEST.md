# Guardian P0 combined test run

## Development verification through 4.8.0

| Check | Evidence | Result |
| --- | --- | --- |
| Clean local checkout with updated sources | 63 tests, panel and resolver builds, Forge lint | Passed |
| Approval expiry on 4.7.0 | Confirmed after five minutes. Guardian rejected the request and no comment appeared. | Passed live |
| Identical submissions on 4.7.0 | Two independent previews on one synthetic issue. The second reservation failed. Reload showed one saved comment. | Passed live |
| Authorized review on 4.8.0 | After deployment the retry proposal showed Possible repeat, a project history citation and the preview button. | Passed live |
| Revoked access and viewer isolation on 4.8.0 | Mocked Jira, Confluence and user identities. Checked evidence suppression, private feedback and comment denial. | Passed locally |

### Remaining release checks

- Use two demo accounts. Restrict a synthetic incident and decision page for one viewer. Verify the panel and Rovo omit private titles, quotes, IDs and drafts. Revoke access between preview and confirmation and verify zero new comments.
- Verify a fresh installation of the same build for both products in an isolated demo environment. Keep the existing installation intact. Check consent, first launch, review, Rovo and Confluence citations. Repeat expiry and duplicate checks on the release candidate.
- Confirm revocation of historically exposed credentials with each provider. Record only the date and outcome. A local file comparison cannot establish revocation.

 Replace example issue keys with your synthetic fixtures. Do not run these steps against another workspace.

## Setup for the joint session
1. Run npm ci, npm test, npm run build and forge lint from guardian. Review the scope change with the demo administrator. The CLI requires approval of MAJOR_VERSION_RULE at deployment.
2. Deploy development only. Upgrade Jira on your isolated demo site. Install the same development app for Confluence on that site for cross-product requests. Review access prompts. Do not enable the standalone server pollers.
3. Verify the installation list and consent for each demo user. Check the Jira panel and select Kontext Guardian in Rovo. Confirm users can see only their own authorized sources. Use synthetic data. Never post private page quotes into a Jira comment.
4. Record build number, user role, issue key, actual result, correct citation, latency and pass/fail for each case. Use Review again after edits.

## Incident reviews
Use the Platform Development demo project. Create each incident before the proposal. Leave them unlinked. Check the category, exact quote, incident key, source label and proposed test. Edit each proposal to address the condition and review again. For each negative control, do not accept an unrelated repeat warning.

| Area | Earlier incident | Proposal | Revised design | Negative control |
| --- | --- | --- | --- | --- |
| Sessions | DEMO-100 | DEMO-102 | Persist session state centrally across restarts | Cache product images |
| API retries | DEMO-103 | DEMO-104 | Deduplicate API retries by operation ID | Retry read-only GET requests |
| Migration | Incident: dropping the orders column caused old workers to fail during rollout | Drop the orders column before old workers stop | Drop the column only after draining old readers and verifying rollback | Add a nullable column |
| Cache | Incident: missing cache invalidation caused stale product prices after edits | Keep a one-day price cache TTL without invalidation | Invalidate price cache entries synchronously on update | Cache immutable icons |
| Authentication | Incident: signing key rotation caused 401 errors for tokens signed by the retired key | Retire the old signing key immediately during token rotation | Retain the old verification key until valid tokens expire | Change login page typography |
| Deployment | Incident: routing traffic to pods before readiness caused 503 errors | Route traffic to pods before readiness passes | Gate traffic on readiness checks during deployment | Change deployment annotations |

## Decision reassessment
1. Create a Confluence page titled DEMO-102 ADR. Write: “Keep Redis as the shared session store. The platform cannot persist sessions across replica replacement. No team owns recovery testing.”
2. In a later, separate page referencing DEMO-102, record: “The platform now persists sessions across replica replacements. The team has not assigned an owner for recovery testing.” Use Jira's canonical page links or include the issue key in each page. Check that one constraint remains open.
3. Update the later page with completed recovery ownership and test evidence. Expect Consider revisiting only if all identified constraints have newer support. This recommendation must never mark a proposal safe or edit a decision.
4. Test a conflicting page, a plan in place of implementation, a denied page, and no Confluence access. Verify unknown or limited coverage where detectable. Search omits invisible pages by design. Ensure Jira still returns a review.
5. Ask Guardian in Rovo to review DEMO-102. Compare evidence IDs, constraint statuses and caveats with the panel. Rovo must not offer to post.

## Safeguards and failure checks
- Edit a proposed test, preview, cancel. Confirm zero comments. Preview again and explicitly confirm once. Check the exact text and author. Confirm no source quotes or restricted data are appended. Double-click and verify one comment.
- Change the proposal or revoke access to an incident after preview. Confirm posting fails. Repeat after five minutes. Try with a user who cannot comment.
- Simulate a timeout in a test harness. Inspect Jira before any retry. Identical comment operations are reserved per issue for 24 hours after success or uncertain delivery. This is bounded duplicate protection, not a transactional guarantee across Jira and storage.
- Test the narrow layout and dark theme. Check unknown evidence, empty states, unavailable storage, provider failures, long text and conflicting records.

## Limits
One risk family and one decision per review. Jira checks up to 40 search hits, selects up to three additional candidates and supports at most ten direct links. Confluence reads up to four current pages and samples the first 2,600 characters per page. Dates are version dates. Every quote is matched to source text, but human judgment is required for relevance. The comment action uses the reviewed Jira evidence only. Confluence assessments are advisory and never inserted automatically.

## P2 read-only Rovo actions
- Review a synthetic issue with a linked decision containing a rejected option and a reason. Ask Rovo to trace that decision. Compare constraints, alternatives, page IDs and version dates with the panel and source. Version dates describe edits, not decision dates.
- Try an unrelated page and repeat after removing page access. Expect no private excerpts. Recheck under a second account.
- Ask for a safeguard on an active risk. Compare with the editable panel test. Verify no comment was posted. Repeat after addressing the condition and with incomplete coverage. Expect no active-risk draft.
- A trace reruns discovery and comparison. If the original page is no longer selected, expect unavailable. The current reviewer evaluates one primary risk per review.
