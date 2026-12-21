# Kontext Guardian · 64-second walkthrough

The English captions double as an optional voiceover. The visuals use cropped staging captures from a synthetic Jira issue. No comment was submitted.

| Start | Show | Narration |
| --- | --- | --- |
| 0:00 | [The proposal](media/review.png) | Would you remove the shared store? To cut costs, checkout would keep each session in one worker's memory. |
| 0:08 | [Jira history](media/review.png) | A restart erased sessions. Guardian found the earlier incident in project history. Compare the two quotes. |
| 0:16 | [Confluence](media/decision.png) | Why did we reject this? The original decision ruled out local memory because replicas restart. |
| 0:24 | [New evidence](media/decision.png) | Two assumptions changed. The platform can persist sessions. The checkout team now owns recovery testing. |
| 0:32 | [The distinction](media/review.png) | Revisit the decision. Keep the warning. A platform capability only helps if the proposed design uses it. |
| 0:40 | [Acceptance test](media/test.png) | Replace a worker during checkout. Send the next request to another replica. Is the customer still signed in? |
| 0:48 | [Human review](media/test.png) | The reviewer decides what to post. Edit and preview the test in Jira. Posting needs confirmation. Rovo stays read-only. |
| 0:56 | [Staging results](media/review.png) | 18 synthetic Rovo reviews Six risky proposals flagged. Six revisions and six controls drew no warnings. Real projects still need testing. |

## Live extension for judges

Open the [linked fixture](JUDGING.md). Ask the Guardian agent to review the issue and trace the original decision. Open the cited incident and compare the two versioned passages. Then change only the session storage line to shared persistent, rerun the panel and show **Condition addressed**. Explain that the test still needs to run. If evidence is incomplete, show the coverage message and verify source access instead of claiming success.
