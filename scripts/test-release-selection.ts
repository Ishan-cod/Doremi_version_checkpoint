import assert from "node:assert/strict";

import type {
    ProductChangeAssessment,
} from "../lib/analysis/types";

import {
    selectApprovedAssessments,
} from "../lib/release_notes/select_approved_changes";

function makeAssessment(
    overrides: Partial<ProductChangeAssessment>
): ProductChangeAssessment {
    return {
        unitId: "unit-1",
        changeTitle: "E-invoice generation",
        summary: "Introduces electronic invoice generation.",

        customerImpact: "customer_facing",
        implementationStatus: "completed",
        releaseStatus: "confirmed_released",
        availability: "plan_limited",
        customerAction: "not_required",

        recommendation: "customer_notes",
        confidence: "high",

        rationale: "Supported by verified evidence.",

        evidence: [
            {
                recordId: "jira:BILL-1421",
                quote: "E-invoice generation",
                supports: "customer_impact",
            },
        ],

        contradictions: [],
        missingInformation: [],

        ...overrides,
    };
}

const assessments = [
    makeAssessment({
        unitId: "customer-feature",
    }),

    makeAssessment({
        unitId: "reported-only",
        releaseStatus: "reported_released",
    }),

    makeAssessment({
        unitId: "internal-refactor",
        customerImpact: "internal_only",
        availability: "internal_only",
        recommendation: "internal_briefing",
    }),

    makeAssessment({
        unitId: "review-required",
        recommendation: "hold_for_review",
    }),

    makeAssessment({
        unitId: "low-confidence",
        confidence: "low",
    }),
];

// Customer publication.
const customerResult = selectApprovedAssessments({
    assessments,
    approvedUnitIds: assessments.map((item) => item.unitId),
    audience: "customer",
});

assert.deepEqual(
    customerResult.selected.map((item) => item.unitId),
    ["customer-feature"]
);

// Internal briefing.
const internalResult = selectApprovedAssessments({
    assessments,
    approvedUnitIds: assessments.map((item) => item.unitId),
    audience: "internal",
});

assert.deepEqual(
    internalResult.selected.map((item) => item.unitId),
    [
        "customer-feature",
        "reported-only",
        "internal-refactor",
    ]
);

// Unapproved assessment must not be selected.
const approvalResult = selectApprovedAssessments({
    assessments,
    approvedUnitIds: ["customer-feature"],
    audience: "customer",
});

assert.deepEqual(
    approvalResult.notApprovedUnitIds,
    [
        "reported-only",
        "internal-refactor",
        "review-required",
        "low-confidence",
    ]
);

// Unknown approval IDs must be rejected.
assert.throws(
    () =>
        selectApprovedAssessments({
            assessments,
            approvedUnitIds: ["does-not-exist"],
            audience: "customer",
        }),
    /Unknown approval IDs/
);

console.log("Release selection tests passed!");

console.log({
    customerNotes: customerResult.selected.length,
    internalNotes: internalResult.selected.length,
    customerExclusions: customerResult.excluded.length,
});