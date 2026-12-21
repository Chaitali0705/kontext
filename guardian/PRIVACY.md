# Kontext Guardian privacy policy

Effective 21 December 2026 · Forge evaluation app

Kontext Guardian reviews proposed changes using the Jira issues and Confluence pages available to the person requesting the review. It processes issue keys, summaries, descriptions, links, page excerpts, versions and timestamps to compare incidents, explain decisions and draft tests. Content may include personal information. Use synthetic examples for evaluation.

## Processing and storage

Guardian uses Atlassian Forge, including Forge AI and Rovo. This app does not forward review content to the standalone Kontext server or an independently configured model provider. Atlassian services may process prompts, responses and operational data under their own policies and your organization's settings.

Guardian uses Forge storage with the following expiration settings.

| Purpose | Stored data | Expiration setting |
| --- | --- | --- |
| Bind reviews and approvals to a viewer and detect edits | Hashed references derived from account, site and issue identifiers, evidence keys, timestamps, fingerprints and approval metadata | 5 minutes |
| Prevent duplicate comments | Operation fingerprint and reservation flag | 24 hours |
| Remember private feedback | Rating or dismissal associated with a pseudonymous viewer and finding | 7 days |

These periods apply to app storage entries. Jira comments posted after confirmation remain in Jira under the site's access and retention settings. People who can see the comment may have different permissions from the reviewer. Remove sensitive details before confirming. Rovo conversations are subject to Atlassian's controls.

## Choices and contact

Use the panel to clear feedback. Contact your site administrator to manage Jira content, access, app removal or a privacy request. For help from the project maintainer, [open a general support request](https://github.com/Chaitali0705/kontext/issues) asking for a private follow-up. GitHub issues are public. Never include private content, identifiers, credentials or installation links there.
