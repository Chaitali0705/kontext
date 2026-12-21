# Kontext Guardian

**Pitch** — Before a checkout change ships, see which outage it could repeat, which assumptions have changed and what to test next.

**Category** — Apps for Software Teams
**Bonus** — Best Agents, Rovo / Assignable agents

## Inspiration

A team proposes removing shared session storage to cut costs. An old incident says customers lost their sessions during rollouts. A newer document says recovery is now supported. Which one should a reviewer trust?

Both can be true. The platform gained a capability. The proposed code still has to use it.

## What it does

Guardian brings that distinction into Jira. A reviewer can compare the proposal with an earlier incident, inspect the original decision and see which assumptions later evidence challenges. Guardian turns the failure into an editable acceptance test. In our example, replace a checkout worker and verify the next request is still authenticated on another replica.

The Kontext Guardian Rovo agent lets a teammate ask for the same review, trace a decision or request a safeguard. The agent reads evidence. Only a person in Jira can confirm posting the draft.

## How we built it

We built Guardian as a standalone Atlassian Forge app using a UI Kit Jira issue panel, a rovo:agent module and three read-only actions. The shared review logic combines structured checks with Forge-hosted language model analysis of prose. Jira and Confluence requests run as the viewer. Guardian checks quoted text against readable sources and reports incomplete coverage. Forge KVS holds short-lived feedback and comment controls. The separate Kontext backend is unnecessary.

## Challenges and lessons

A migration proposal that explicitly waited for old readers to drain still triggered a warning in an earlier panel build. Recognizing a dangerous operation was only half the task. We also had to recognize when the proposal changed the order of operations. That became a regression case.

## What we verified

On staging 2.2.0, Rovo returned the expected class on 18 synthetic cases across six risk families. All six risky proposals drew warnings. Six revisions and six unrelated controls drew none. The twelve relevant reviews cited their expected incidents. These are fixture results, not an estimate of production accuracy or time saved.

## What's next

Test unfamiliar projects with independent reviewers. Measure missed warnings, false warnings and time to a verified source against manual lookup. Expand failure patterns only after adding revised proposals and unrelated controls.

## Organizer handoff — keep out of the public description

- Confirm team eligibility, the Forge build timeline and disclosure of existing Kontext work against the [rules](https://codegeist2026.devpost.com/rules).
- Review scopes and content rights. After owner approval, deploy the reviewed release, enable distribution and test the installation link with a separate authorized site admin. Verify the agent, panel, source permissions and cancellation flow on the distributed build.
- Publish the reviewed English demo on YouTube with public visibility after approval. Check playback signed out. Add the video, working installation URL and [judge instructions](JUDGING.md) to Devpost. Verify links from a judge's perspective.
- Review team credits, category, bonus selection and technology fields. Have the entrant accept terms and submit before the official cutoff.
