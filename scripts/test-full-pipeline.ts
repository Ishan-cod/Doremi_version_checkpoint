
import assert from "node:assert/strict";

import type {
    EvidenceRecord,
} from "../../agent/subagents/data_collectors/lib/normalization/types.ts";

import {
    correlateEvidence,
} from "../lib/correlation/correlate";

import {
    buildCorrelationCandidates,
} from "../lib/correlation/candidate_generator";

import {
    buildAnalysisUnits,
} from "../lib/analysis/build_analysis_units";

import {
    AnalysisOutputSchema,
} from "../lib/analysis/output_schema";
import { AnalysisUnit } from "#lib/analysis/types.js";

import {
    validateSemanticDecisions,
    validateAnalysisAssessments,
} from "../lib/analysis/validation";

// ==========================================
// 1. Synthetic evidence factory
// ==========================================

function makeRecord(
    source: EvidenceRecord["source"],
    kind: EvidenceRecord["kind"],
    scope: EvidenceRecord["scope"],
    externalId: string,
    title: string,
    description: string,
): EvidenceRecord {
    return {
        id: `${source}:${externalId}`,
        source,
        kind,
        scope,

        repository:
            source === "github" ? scope.id : undefined,

        externalId,
        title,
        description,

        url: null,
        author: null,
        providerStatus: null,
        labels: [],

        timestamps: {
            createdAt: null,
            updatedAt: null,
            closedAt: null,
            mergedAt: null,
            authoredAt: null,
            committedAt: null,
        },

        lifecycle: {
            isMerged: null,
            deploymentStatus: "unknown",
            customerAvailability: "unknown",
            rollbackStatus: "unknown",
            customerFacing: "unknown",
        },

        content: {},

        provenance: {
            provider: source,
            apiUrl: null,
            collectedAt: "2026-12-12T00:00:00Z",
        },
    };
}

// ==========================================
// 2. Synthetic records
// ==========================================

const jiraScope = {
    type: "project" as const,
    id: "BILL",
    name: "BILL",
};

const githubScope = {
    type: "repository" as const,
    id: "acme/billing",
    name: "acme/billing",
};

const slackScope = {
    type: "channel" as const,
    id: "C123",
    name: "product",
};

const records: EvidenceRecord[] = [
    // Deterministic relationship: Jira + GitHub + Slack.

    makeRecord(
        "ticket_tracker",
        "ticket",
        jiraScope,
        "BILL-1421",
        "E-invoice IRN generation",
        "Implement E-invoice generation for billing customers."
    ),

    makeRecord(
        "github",
        "pull_request",
        githubScope,
        "acme/billing#882",
        "Implement E-invoice generation",
        "Implements BILL-1421."
    ),

    makeRecord(
        "slack",
        "message",
        slackScope,
        "C123:invoice",
        "E-invoice availability",
        "BILL-1421 is available to Pro customers. See PR #882."
    ),

    // Semantic relationship: Hindi reports.

    makeRecord(
        "ticket_tracker",
        "ticket",
        jiraScope,
        "BILL-1398",
        "Hindi reports interface",
        "Add Hindi translations to reports."
    ),

    makeRecord(
        "slack",
        "message",
        slackScope,
        "C123:hindi",
        "Hindi reports beta",
        "Hindi translations for reports are ready for beta."
    ),

    // Uncertain relationship: printing.

    makeRecord(
        "ticket_tracker",
        "ticket",
        jiraScope,
        "BILL-1500",
        "Move print button",
        "Move print action into the kebab menu."
    ),

    makeRecord(
        "slack",
        "message",
        slackScope,
        "C123:printing",
        "Invoice printing discussion",
        "Recent changes in invoice printing."
    ),

    // Unrelated records.

    makeRecord(
        "github",
        "commit",
        githubScope,
        "abcdef123456",
        "Improve database indexing",
        "Optimize database queries."
    ),

    makeRecord(
        "slack",
        "message",
        slackScope,
        "C123:pdf",
        "Invoice PDF rendering",
        "Reduce PDF rendering latency."
    ),
];

// ==========================================
// 3. Deterministic correlation
// ==========================================

const deterministic = correlateEvidence(records);

console.log(
    "Deterministic groups:",
    deterministic.groups.length
);

console.log(
    "Unmatched records:",
    deterministic.unmatchedRecordIds.length
);

// ==========================================
// 4. Semantic candidate generation
// ==========================================

const candidates = buildCorrelationCandidates(
    records,
    deterministic,
    20,
    3
);

assert.ok(Array.isArray(candidates));

console.log(
    "Semantic candidates:",
    candidates.length
);

// ==========================================
// 5. Mock semantic-correlator response
// ==========================================

// Simulates the structured output from evidence_correlator.
// No model is called.

const semanticOutput = {
    decisions: [
        {
            candidateId: "mock-hindi",
            recordAId: "ticket_tracker:BILL-1398",
            recordBId: "slack:C123:hindi",
            decision: "related" as const,
            confidence: "medium" as const,
            rationale: "Both discuss Hindi translations for reports.",
            evidence: {
                recordAQuote: "Hindi reports interface",
                recordBQuote: "Hindi reports beta",
            },
        },

        {
            candidateId: "mock-print",
            recordAId: "ticket_tracker:BILL-1500",
            recordBId: "slack:C123:printing",
            decision: "uncertain" as const,
            confidence: "low" as const,
            rationale: "Both discuss printing, but the exact change is unclear.",
            evidence: null,
        },

        {
            candidateId: "mock-unrelated",
            recordAId: "github:abcdef123456",
            recordBId: "slack:C123:pdf",
            decision: "not_related" as const,
            confidence: "low" as const,
            rationale: "Database indexing and PDF rendering are different changes.",
            evidence: null,
        },
    ],
};

// Adapt the mock output to the builder's input format.
const validatedSemanticDecisions =
    validateSemanticDecisions(
        records,
        semanticOutput.decisions
    );

const semanticDecisionsForBuilder =
    validatedSemanticDecisions.map((decision) => ({
        ...decision,

        recordIds: [
            decision.recordAId,
            decision.recordBId,
        ] as [string, string],
    }));
// ==========================================
// 6. Build analysis units
// ==========================================

const analysisResult = buildAnalysisUnits({
    records,
    deterministicGroups: deterministic.groups,
    semanticDecisions: semanticDecisionsForBuilder,
    maxUnits: 20,
});

console.log(
    "Analysis units:",
    analysisResult.units.length
);

function findUnit(recordId: string) {
    return analysisResult.units.find(
        (unit) => unit.recordIds.includes(recordId)
    );
}

function sameUnit(a: string, b: string): boolean {
    return findUnit(a)?.id === findUnit(b)?.id;
}

// Deterministic evidence must merge.
assert.ok(
    sameUnit(
        "ticket_tracker:BILL-1421",
        "github:acme/billing#882"
    )
);

assert.ok(
    sameUnit(
        "ticket_tracker:BILL-1421",
        "slack:C123:invoice"
    )
);

// Semantic related evidence must merge.
assert.ok(
    sameUnit(
        "ticket_tracker:BILL-1398",
        "slack:C123:hindi"
    )
);

// Uncertain evidence must not merge.
assert.ok(
    !sameUnit(
        "ticket_tracker:BILL-1500",
        "slack:C123:printing"
    )
);

// Unrelated evidence must not merge.
assert.ok(
    !sameUnit(
        "github:abcdef123456",
        "slack:C123:pdf"
    )
);

// Uncertain relationships should remain visible.
for (const recordId of [
    "ticket_tracker:BILL-1500",
    "slack:C123:printing",
]) {
    const unit = findUnit(recordId);

    assert.ok(unit);

    assert.ok(
        unit.relationships.some(
            (relationship) => relationship.type === "uncertain"
        )
    );
}

// No record should disappear or be duplicated.
const assignedRecordIds = analysisResult.units.flatMap(
    (unit) => unit.recordIds
);

assert.equal(
    new Set(assignedRecordIds).size,
    records.length
);

// ==========================================
// 7. Mock analysis-agent response
// ==========================================

// One mock assessment for every analysis unit.
const mockAnalysisOutput = {
    assessments: analysisResult.units.map((unit) => {
        const firstRecord = unit.evidence[0];

        assert.ok(firstRecord);

        return {
            unitId: unit.id,

            changeTitle: firstRecord.title,
            summary: `Assessment of ${firstRecord.title}`,

            customerImpact: "uncertain" as const,
            implementationStatus: "unknown" as const,
            releaseStatus: "unknown" as const,
            availability: "unknown" as const,
            customerAction: "unknown" as const,
            recommendation: "hold_for_review" as const,

            confidence: "low" as const,

            rationale: "Mock assessment for offline testing.",

            evidence: [
                {
                    recordId: firstRecord.id,
                    quote: firstRecord.title,
                    supports: "customer_impact" as const,
                },
            ],

            contradictions: [],
            missingInformation: [],
        };
    }),
};

// ==========================================
// 8. Validate analysis output schema
// ==========================================

const parsedAnalysis = AnalysisOutputSchema.safeParse(
    mockAnalysisOutput
);

if (!parsedAnalysis.success) {
    throw new Error(
        JSON.stringify(parsedAnalysis.error.issues, null, 2)
    );
};

assert.equal(
    parsedAnalysis.success,
    true,
    "Mock analysis should pass the output schema."
);

// ==========================================
// 9. Validate assessment IDs and evidence
// ==========================================

const validation = validateAnalysisAssessments(
  analysisResult.units,
  parsedAnalysis.data.assessments
);

assert.equal(
  validation.assessments.length,
  analysisResult.units.length
);

assert.equal(
  validation.unassessedUnitIds.length,
  0
);

assert.equal(
  validation.assessments.every(
    (assessment) => assessment.evidence.length > 0
  ),
  true
);

const unitMap = new Map<string, AnalysisUnit>(
    analysisResult.units.map((unit) => [
        unit.id,
        unit,
    ])
);




// ==========================================
// 10. Test rejection of fabricated evidence
// ==========================================

const firstAssessment = parsedAnalysis.data.assessments[0];

assert.ok(firstAssessment);

const fabricatedAssessment = {
  ...firstAssessment,

  confidence: "high" as const,
  recommendation: "customer_notes" as const,

  evidence: [
    {
      recordId: firstAssessment.evidence[0].recordId,
      quote: "This quote was completely fabricated.",
      supports: "customer_impact" as const,
    },
  ],
};

assert.throws(
  () =>
    validateAnalysisAssessments(
      analysisResult.units,
      [{
        ...firstAssessment,
        unitId: "nonexistent-unit",
      }]
    ),
  /unknown unit/i
);

assert.throws(
  () =>
    validateAnalysisAssessments(
      analysisResult.units,
      [firstAssessment, firstAssessment]
    ),
  /duplicate assessment/i
);

const fabricatedResult = validateAnalysisAssessments(
  analysisResult.units,
  [fabricatedAssessment]
);

assert.equal(
  fabricatedResult.assessments[0].evidence.length,
  0
);

assert.equal(
  fabricatedResult.assessments[0].recommendation,
  "hold_for_review"
);

assert.equal(
  fabricatedResult.assessments[0].confidence,
  "low"
);

console.log("Fabricated quote rejected by production validator.");

// ==========================================
// Final result
// ==========================================

console.log("\n==============================");
console.log("FULL PIPELINE TEST PASSED");
console.log("==============================");

console.log({
    inputRecords: records.length,
    deterministicGroups: deterministic.groups.length,
    semanticCandidates: candidates.length,
    analysisUnits: analysisResult.units.length,
    mockAssessments: parsedAnalysis.data.assessments.length,
    fabricatedQuoteRejected: true,
});
