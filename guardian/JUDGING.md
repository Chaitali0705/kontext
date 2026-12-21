# Try Guardian in a Jira project

Use the installation link in the submission as a site administrator on an isolated Atlassian Cloud site. Review the permissions and install for the products requested. Use a project where you can create and link work items. Enable Rovo for the agent and provide readable Confluence content for decision tracing. No external credentials or Kontext server are required.

## Reproduce a warning

1. Create a Bug called **Lost checkout sessions**. Put each line below in a separate plain paragraph in the description.

       Failure: session loss on replica replacement
       Cause: process-local sessions

2. In the same project create **Reduce checkout storage costs**. Use these two paragraphs and link it to the bug using *relates to*.

       Component: sessions
       Session storage: process-local

3. Open the proposal's app actions and select **Kontext Guardian**. Allow access if prompted. Check **Possible repeat** and open the cited incident. The problem is losing state when a worker is replaced.
4. In Rovo choose **Kontext Guardian**. Substitute the actual proposal key for KEY in the prompt below.

   > Review KEY using review-change. Cite the incident and discovery source. Use suggest-safeguards to draft one acceptance test. Keep the review read-only.

5. In Jira inspect the suggested test. Preview and cancel. Confirming would post a real comment. A draft is not a test result.

## Test the decision separately

Publish two readable Confluence pages, using the proposal key in both titles. Link them to the proposal and allow search indexing. Put the following short passages near the top, in separate paragraphs.

**KEY — Session decision**

> We chose a shared persistent session store.
>
> We rejected process-local memory because replicas restart.
>
> The platform cannot persist sessions across replica replacement.
>
> No team owns recovery testing.

**KEY — Recovery evidence**

> The platform now persists sessions across replica replacements.
>
> The checkout team now owns recovery testing and completed the replica replacement test.

Review again. Ask Rovo to use `trace-decision` with KEY and the decisionPage returned by review-change. Inspect both sources, versions and quotations. The staging example showed **Consider revisiting** alongside **Possible repeat**. Platform capability and ownership changed. A proposal storing sessions only in worker memory still loses them when that worker disappears. Version dates describe edits and may differ from decision dates.

## Change one variable

Replace only the storage line with `Session storage: shared persistent`. Save and select **Review again**. Expect **Condition addressed**. Verify by replacing the worker during checkout and sending the next request to another replica. Then change the component to images to try **Outside scope**.

If results differ, check the direct link, paragraph format, current access and competing incidents. For missing pages check indexing and page visibility. If AI is unavailable, use the structured Jira case and inspect sources manually. Treat limited coverage or no match as unknown. Never widen permissions to force a result. If a comment request times out, inspect Jira before attempting another write.
