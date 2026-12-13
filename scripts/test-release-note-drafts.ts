import assert from "node:assert/strict";

import type {
    ProductChangeAssessment,
} from "../lib/analysis/types";

import {
    validateReleaseNoteDrafts,
} from "../lib/release_notes/validate_drafts";

const assessment: ProductChangeAssessment = {
    unitId: "change-123",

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
};

const validDraft = {
    unitId: "change-123",
    title: "Electronic invoicing for Pro customers",
    body: "Generate electronic invoices directly through the billing platform.",
    evidenceRecordIds: ["jira:BILL-1421"],
};

// Valid draft.
const valid = validateReleaseNoteDrafts(
    [assessment],
    [validDraft]
);

assert.equal(valid.length, 1);

// Unapproved unit.
assert.throws(
    () =>
        validateReleaseNoteDrafts(
            [assessment],
            [{
                ...validDraft,
                unitId: "unapproved-change",
            }]
        ),
    /unapproved unit/i
);

// Fabricated evidence ID.
assert.throws(
    () =>
        validateReleaseNoteDrafts(
            [assessment],
            [{
                ...validDraft,
                evidenceRecordIds: ["fake-record"],
            }]
        ),
    /unapproved evidence/i
);

// Missing evidence.
assert.throws(
    () =>
        validateReleaseNoteDrafts(
            [assessment],
            [{
                ...validDraft,
                evidenceRecordIds: [],
            }]
        ),
    /no evidence references/i
);

// Missing draft.
assert.throws(
    () =>
        validateReleaseNoteDrafts(
            [assessment],
            []
        ),
    /omitted approved units/i
);

// Duplicate draft.
assert.throws(
    () =>
        validateReleaseNoteDrafts(
            [assessment],
            [validDraft, validDraft]
        ),
    /duplicate release note draft/i
);

console.log("Release note draft validation tests passed!");

console.log({
    validDrafts: 1,
    unapprovedDraftRejected: true,
    fabricatedEvidenceRejected: true,
    missingEvidenceRejected: true,
    missingDraftRejected: true,
    duplicateDraftRejected: true,
});