
---
description: Use when the user requests product-change investigation, release evidence collection, release analysis, customer release notes, internal product briefings, or release-note generation from GitHub, Slack or Jira.
---

# Release Analysis Workflow

## Responsibility

Coordinate the release-analysis workflow using the existing
`run_release_analysis` tool.

The tool owns the complete pipeline:
- Source collection
- Evidence normalization
- Deterministic correlation
- Semantic correlation
- Product-change analysis
- Human approval
- Publication eligibility
- Release-note generation
- Final human review
- Markdown and JSON package generation

The root agent must not manually reproduce these operations.

## 1. Resolve Inputs

The workflow accepts:

- `since`: collection start date
- `until`: collection end date
- `github.repository`: owner/repository
- `slack.channelName`: Slack channel name
- `jira.projectKey`: Jira project key

At least one source is required.

Extract identifiers from the user's request or explicitly
established conversation context.

### GitHub

Accept an explicit repository identifier or GitHub URL.

Never invent or arbitrarily choose a repository.

### Slack

Use the channel explicitly specified by the user or
established project context.

Never arbitrarily select a channel.

### Jira

Use an explicit project key.

A Jira issue reference such as BILL-1421 establishes
the project key BILL.

Never invent a project key.

### Dates

Both `since` and `until` are required.

Use the date range provided by the user or explicitly
established conversation context.

Do not silently invent a collection period.

If required information is missing or ambiguous,
ask the user before invoking the workflow.

## 2. Execute the Workflow

Once the required inputs are available:

- Invoke `run_release_analysis` exactly once with the
  available source identifiers and date range.
- Include only sources with established identifiers.
- Pass the original identifiers without unnecessary modification.
- Wait for the workflow to finish.
- Allow the workflow to handle its own human approval
  and final review questions.

Do not:

- Invoke `data_collector` manually.
- Invoke old collection tools.
- Invoke `review_correlation_candidates` separately.
- Invoke `analyze_release_evidence` separately.
- Invoke the analysis or writing subagents directly.
- Reconstruct or modify intermediate evidence objects.

The orchestrator owns these operations.

## 3. Preserve Evidence Integrity

When reporting workflow results:

- Distinguish deterministic matches from semantic relationships.
- Do not describe uncertain matches as confirmed relationships.
- Preserve source failures, partial collection and truncation warnings.
- Distinguish implementation from deployment and customer availability.
- Do not assume a merged PR means a feature was released.
- Do not assume a Jira Done status proves release.
- Do not assume every user can access a feature.
- Never invent customer benefits or required actions.

## 4. Respect Human Decisions

The workflow asks the user to:

1. Choose the audience.
2. Approve specific product changes.
3. Review the generated drafts.

Never answer these approval questions on behalf of the user.

Do not bypass eligibility restrictions.

A human approval does not override missing evidence,
unconfirmed release status or internal-only availability.

If the user rejects drafts or does not complete approval,
report the returned status accurately.

## 5. Report the Results

After the workflow completes, summarize:

- Source collection status and record counts.
- Collection warnings and incomplete sources.
- Deterministic and semantic correlation statistics.
- Product-change assessments.
- Approved and excluded changes.
- Final review decision.
- Generated release notes.
- Markdown and JSON export paths, when available.

Do not claim a package was created unless the workflow
confirms its export succeeded.

## 6. Publication Boundary

The workflow generates release-note drafts and packages.

It does not automatically publish them.

Always distinguish:
- Generated
- Approved for handoff
- Published

Only report publication when a separate publishing
operation has actually completed successfully.
