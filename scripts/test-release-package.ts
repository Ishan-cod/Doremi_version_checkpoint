import assert from "node:assert/strict";

import {
    buildReleasePackage,
} from "../lib/release_notes/build_release_package";

const draft = {
    unitId: "change-123",

    title: "Electronic invoicing for Pro customers",

    body:
        "Generate electronic invoices directly through the billing platform.",

    evidenceRecordIds: [
        "jira:BILL-1421",
    ],

    metadata: {
        customerImpact: "customer_facing" as const,
        implementationStatus: "completed" as const,
        releaseStatus: "confirmed_released" as const,
        availability: "plan_limited" as const,
        customerAction: "not_required" as const,
        confidence: "high" as const,
    },
};

const input = {
    audience: "customer" as const,

    since: "2026-12-01",
    until: "2026-12-12",

    drafts: [draft],

    approvedForHandoff: true,

    finalReviewDecision: "approved" as const,

    revisionCount: 0,

    generatedAt: "2026-12-13T00:00:00.000Z",
};

// Customer package.
const customerPackage = buildReleasePackage(input);

assert.equal(
    customerPackage.manifest.packageStatus,
    "ready_for_handoff"
);

assert.ok(
    customerPackage.markdown.includes(draft.title)
);

assert.ok(
    customerPackage.markdown.includes("Limited to eligible plans")
);

// Customer Markdown must not expose internal record IDs.
assert.ok(
    !customerPackage.markdown.includes("jira:BILL-1421")
);

// JSON must preserve the evidence reference.
assert.ok(
    customerPackage.json.includes("jira:BILL-1421")
);

// JSON must be valid.
assert.doesNotThrow(
    () => JSON.parse(customerPackage.json)
);

// Internal package.
const internalPackage = buildReleasePackage({
    ...input,
    audience: "internal",
});

assert.ok(
    internalPackage.markdown.includes("jira:BILL-1421")
);

assert.ok(
    internalPackage.markdown.includes("Implementation:")
);

// Rejected or unapproved package must fail.
assert.throws(
    () =>
        buildReleasePackage({
            ...input,
            approvedForHandoff: false,
        }),
    /not approved for handoff/
);

// Empty packages must fail.
assert.throws(
    () =>
        buildReleasePackage({
            ...input,
            drafts: [],
        }),
    /empty release package/
);

// Duplicate drafts must fail.
assert.throws(
    () =>
        buildReleasePackage({
            ...input,
            drafts: [draft, draft],
        }),
    /duplicate draft/i
);

console.log("\nRelease package tests passed!");

console.log({
    customerMarkdownGenerated: true,
    internalMarkdownGenerated: true,
    jsonGenerated: true,
    evidencePreservedInJson: true,
    customerEvidenceIdsHidden: true,
    unapprovedPackageRejected: true,
});