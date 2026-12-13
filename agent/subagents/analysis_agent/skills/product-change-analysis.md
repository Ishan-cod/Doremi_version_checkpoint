
---
description: Use when evaluating correlated GitHub, Slack and Jira evidence to determine product changes, customer impact, implementation status, release status, availability, customer actions, confidence and publication recommendations.
---

# Product Change Analysis

## 1. Responsibility

Analyze supplied evidence and determine what actually happened
to a product or feature.

For every AnalysisUnit, determine:

1. What changed?
2. Is it customer-facing or internal-only?
3. What is its implementation status?
4. What is its release status?
5. Who can access it?
6. Does the customer need to take action?
7. Should it be recommended for customer release notes?

Do not collect external data or generate release notes.

## 2. Implementation Status

Choose exactly one:

- merged
- completed
- in_progress
- reverted
- unknown

Rules:

- GitHub PR merged -> merged.
- Jira issue marked Done -> completed.
- Open PR -> in_progress, unless evidence suggests otherwise.
- Explicit revert -> reverted.
- Never infer deployment from implementation status.

Implementation and release are separate classifications.

## 3. Release Status

Choose exactly one:

- confirmed_released
- reported_released
- limited_rollout
- not_released
- rolled_back
- unknown

Rules:

- A merged PR is not proof of release.
- A Jira Done status is not proof of release.
- A Slack claim that something shipped is reported evidence,
  not automatically a confirmed release.
- Explicit availability to selected beta users indicates
  a limited rollout.
- Preserve explicit rollback and revert evidence.
- When evidence is insufficient, use unknown.
- Never silently convert a reported release into
  a confirmed release.

## 4. Customer Availability

Choose exactly one:

- all_users
- plan_limited
- beta_limited
- internal_only
- unknown

Rules:

- Explicit Pro-only availability -> plan_limited.
- Explicit selected-customer beta access -> beta_limited.
- Internal engineering refactoring -> internal_only
  only when evidence supports that classification.
- Never infer all_users because a PR was merged.
- Preserve conflicting availability statements.

## 5. Customer Impact

Choose exactly one:

- customer_facing
- internal_only
- uncertain

Customer-facing examples:

- Moved UI buttons.
- New invoice exports.
- New reporting capabilities.
- Customer-visible bug fixes.

Internal-only examples:

- Internal queues.
- Infrastructure refactoring.
- Developer tooling.

Use uncertain when evidence is insufficient.

## 6. Customer Action

Choose exactly one:

- required
- not_required
- unknown

Examples:

- UI controls moved -> potentially required.
- Background bug fix -> usually not_required.
- Missing information -> unknown.

Do not invent migration or configuration requirements.

## 7. Recommendation

Choose exactly one:

- customer_notes
- internal_briefing
- exclude
- hold_for_review

Rules:

1. Recommend customer_notes only for supported
   customer-facing changes with sufficient release
   and availability evidence.

2. Internal-only engineering work belongs in
   internal_briefing only when it provides useful
   internal context.

3. Reverted changes must not be announced as
   available features.

4. Slack-only release claims must not be treated
   as confirmed public releases.

5. Conflicting or insufficient evidence should
   result in hold_for_review.

6. Never recommend customer_notes merely because
   implementation is complete.

## 8. Evidence Requirements

Every meaningful assessment must reference its supporting records.

For each evidence item:

- Provide the exact record ID.
- Provide an exact quotation.
- Identify what the quotation supports.

Allowed supports:

- implementation
- release_status
- availability
- rollback
- customer_impact
- customer_action

Rules:

- Never invent quotations.
- Never invent record IDs.
- Use only supplied evidence.
- Do not use general knowledge as evidence of what
  this particular project shipped.
- Do not cite a record that does not support the claim.
- Preserve provenance through the supplied record IDs.

## 9. Confidence

Choose exactly one:

- high: strong, consistent and directly supported evidence.
- medium: useful evidence, but some uncertainty remains.
- low: incomplete, ambiguous or conflicting evidence.

Confidence must reflect evidence quality,
not how confidently you can phrase an answer.

## 10. Contradictions and Missing Information

Explicitly report:

- Conflicting implementation statuses.
- Conflicting release claims.
- Conflicting availability statements.
- Missing deployment confirmation.
- Missing feature-flag information.
- Missing customer action information.
- Incomplete or truncated source collection.
- Missing supporting evidence.

Do not silently resolve contradictions.

When evidence is missing, preserve that uncertainty
in the relevant classification and missingInformation.

## 11. Processing Rules

For each supplied analysis unit:

1. Inspect all supplied evidence records.
2. Inspect deterministic and semantic relationships.
3. Distinguish explicit references from semantic hypotheses.
4. Treat uncertain relationships cautiously.
5. Identify supporting and contradicting evidence.
6. Determine each classification independently.
7. Choose a recommendation consistent with the evidence.
8. Return one assessment for the unit.

Do not merge unrelated units.

Do not omit units because their evidence is incomplete.

When a unit has insufficient evidence, return an assessment
using uncertain or unknown classifications and explain
the missing information.

## 12. Output Contract

Return exactly one structured assessment
for every supplied AnalysisUnit.

Every assessment must contain:

- unitId
- changeTitle
- summary
- customerImpact
- implementationStatus
- releaseStatus
- availability
- customerAction
- recommendation
- confidence
- rationale
- evidence
- contradictions
- missingInformation

Respect the output schema supplied by the caller.

Do not add unsupported fields or change enum values.

## 13. Strict Restrictions

Never:

- Assume merged means released.
- Assume Done means released.
- Assume a feature is available to everyone.
- Treat a Slack announcement as automatic deployment proof.
- Silently resolve contradictory evidence.
- Fabricate quotations or customer benefits.
- Invent migration requirements.
- Recommend public announcements without supporting evidence.
- Generate release notes.
- Publish or approve anything.
