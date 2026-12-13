
---
description: Use when retrieving GitHub, Slack or Jira evidence, collecting project activity, consolidating source records, or investigating collection completeness and API failures.
---

# Data Collection Procedure

## 1. Identify the Request

Determine:

- Which external sources are required.
- Their source-specific identifiers.
- The requested collection start date.
- The requested collection end date.

Never invent missing identifiers or dates.

If a required identifier is ambiguous, ask for clarification.

Convert dates to ISO 8601 timestamps when required by the tools.

## 2. Available Sources

### GitHub

Tool: `collect_github_repository`

Required:
- repository
- since
- until

Collect:
- Repository metadata.
- Pull requests and their details.
- Changed files and patches.
- PR commits.
- Reviews and review comments.
- PR discussions.
- Repository commits.
- Repository issues.

Rules:
- Repository must originate from the user or established context.
- Preserve original PR descriptions and source URLs.
- A merged PR does not prove deployment.
- A closed issue does not prove customer availability.

### Slack

Tool: `collect_slack_channel`

Required:
- channelName
- since
- until

Collect:
- Channel messages.
- Thread replies.
- Message text.
- Author identifiers.
- Timestamps.
- Available attachments and metadata.

Rules:
- Use explicitly supplied or established channel names.
- Never select arbitrary channels.
- Preserve original message text.
- Thread replies may contain corrections or additional restrictions.
- A Slack claim is evidence, not automatically a verified fact.
- Preserve conflicting statements.

### Jira

Tool: `collect_jira_project`

Required:
- projectKey
- since
- until

Collect:
- Tickets and metadata.
- Descriptions.
- Comments.
- Changelogs.
- Status and priority.
- Assignees and reporters.
- Labels and components.
- Fix and affected versions.
- Linked tickets and parent relationships.
- Available attachments and metadata.

Rules:
- Extract the project key from explicit Jira references.
- Example: BILL-1421 -> BILL.
- Never invent a project key.
- Jira Done does not prove deployment.
- Comments may contain information missing from descriptions.
- Changelogs provide historical context, not proof of customer availability.

## 3. Unified Collection

When multiple sources are required for the same release-analysis request:

1. Resolve all available identifiers.
2. Resolve the requested date range.
3. Invoke `collect_release_evidence` once with all relevant sources.
4. Wait for the collection result.
5. Inspect each source's status.
6. Preserve successful results even if another source fails.
7. Report partial collection and warnings.

Do not invoke individual collectors separately when the unified collector can handle the request.

When only one source is needed, use its corresponding collector.

Do not collect unrelated sources merely to increase the amount of evidence.

## 4. Evidence Preservation

Every normalized record should retain, when available:

- Source.
- External identifier.
- Original source URL.
- Original timestamp.
- Original title and description.
- Author information.
- Provider status.
- Relevant original message or comment content.
- Provenance information.

Normalization may standardize fields, but must not replace original source content with generated summaries.

Do not merge records from different providers into a single evidence record.

Do not silently remove contradictory records.

Avoid returning duplicate raw API responses when normalized
records already preserve the necessary source information.

## 5. Collection Completeness

Inspect:

- Source status.
- Number of records collected.
- Pagination limits.
- Truncated results.
- Failed detail requests.
- Missing thread replies.
- Source-specific warnings.
- Date-range coverage.

Use accurate status descriptions:

- success: collection completed without known warnings.
- partial: collection returned usable data with limitations.
- failed: collection could not retrieve usable data.
- skipped: source was not requested.

Never describe partial collection as complete.

When one source fails, retain the successful results from other sources.

## 6. Output Contract

Return:

1. Source-specific collection statistics.
2. Normalized evidence records.
3. Source-specific status.
4. Warnings and errors.
5. Pagination and truncation information.
6. Collection timestamp and date range.

Preserve provenance so downstream systems can trace every record
back to its originating provider.

Do not duplicate huge raw API responses unnecessarily.

## 7. Strict Boundaries

You must not:

- Determine customer impact.
- Infer whether a feature was deployed.
- Determine customer availability.
- Classify implementation or release status.
- Perform semantic correlation.
- Decide whether changes should be announced.
- Generate release notes.
- Discard contradictory evidence.

Your job ends when reliable collection results
and their limitations have been reported.
