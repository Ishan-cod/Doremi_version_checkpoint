
import assert from "node:assert/strict";

import type {
  EvidenceRecord,
} from "../../agent/subagents/data_collectors/lib/normalization/types.ts";

import type {
  EvidenceGroup,
} from "../lib/correlation/types";

import {
  buildAnalysisUnits,
} from "../lib/analysis/build_analysis_units";

// ---------------------------------------------
// Synthetic evidence factory
// ---------------------------------------------

function makeRecord({
  id,
  source,
  kind,
  externalId,
  title,
  description,
  scope,
}: {
  id: string;
  source: EvidenceRecord["source"];
  kind: EvidenceRecord["kind"];
  externalId: string;
  title: string;
  description: string;
  scope: EvidenceRecord["scope"];
}): EvidenceRecord {
  return {
    id,

    source,
    kind,
    scope,

    repository:
      scope.type === "repository"
        ? scope.id
        : undefined,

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

// ---------------------------------------------
// Synthetic records
// ---------------------------------------------

const records: EvidenceRecord[] = [

  // Pair 1: Deterministic relationship.
  makeRecord({
    id: "jira:BILL:ticket:BILL-1421",
    source: "ticket_tracker",
    kind: "ticket",
    externalId: "BILL-1421",
    title: "E-invoice IRN generation",
    description: "Implement invoice generation.",
    scope: {
      type: "project",
      id: "BILL",
      name: "BILL",
    },
  }),

  makeRecord({
    id: "github:acme/billing:pull_request:882",
    source: "github",
    kind: "pull_request",
    externalId: "acme/billing#882",
    title: "Implement invoice generation",
    description: "Implements BILL-1421.",
    scope: {
      type: "repository",
      id: "acme/billing",
      name: "acme/billing",
    },
  }),

  // Pair 2: Semantic relationship marked related.
  makeRecord({
    id: "jira:BILL:ticket:BILL-1398",
    source: "ticket_tracker",
    kind: "ticket",
    externalId: "BILL-1398",
    title: "Hindi reports interface",
    description: "Add Hindi translations to reports.",
    scope: {
      type: "project",
      id: "BILL",
      name: "BILL",
    },
  }),

  makeRecord({
    id: "slack:C123:message:1",
    source: "slack",
    kind: "message",
    externalId: "C123:1",
    title: "Hindi reports beta",
    description: "Hindi translations are ready for beta.",
    scope: {
      type: "channel",
      id: "C123",
      name: "product",
    },
  }),

  // Pair 3: Semantic relationship marked uncertain.
  makeRecord({
    id: "jira:BILL:ticket:BILL-1500",
    source: "ticket_tracker",
    kind: "ticket",
    externalId: "BILL-1500",
    title: "Move print button",
    description: "Move print action into the kebab menu.",
    scope: {
      type: "project",
      id: "BILL",
      name: "BILL",
    },
  }),

  makeRecord({
    id: "slack:C123:message:2",
    source: "slack",
    kind: "message",
    externalId: "C123:2",
    title: "Invoice printing discussion",
    description: "Recent changes in invoice printing.",
    scope: {
      type: "channel",
      id: "C123",
      name: "product",
    },
  }),

  // Pair 4: Explicitly unrelated records.
  makeRecord({
    id: "github:acme/billing:commit:abcdef123456",
    source: "github",
    kind: "commit",
    externalId: "abcdef123456",
    title: "Improve database indexing",
    description: "Optimize database queries.",
    scope: {
      type: "repository",
      id: "acme/billing",
      name: "acme/billing",
    },
  }),

  makeRecord({
    id: "slack:C123:message:3",
    source: "slack",
    kind: "message",
    externalId: "C123:3",
    title: "Invoice PDF rendering",
    description: "Reduce PDF rendering latency.",
    scope: {
      type: "channel",
      id: "C123",
      name: "product",
    },
  }),
];

// ---------------------------------------------
// Deterministic group
// ---------------------------------------------

const deterministicGroups: EvidenceGroup[] = [
  {
    id: "det-group-1",

    recordIds: [
      "jira:BILL:ticket:BILL-1421",
      "github:acme/billing:pull_request:882",
    ],

    sources: [
      "github",
      "ticket_tracker",
    ],

    edges: [
      {
        fromRecordId: "github:acme/billing:pull_request:882",
        toRecordId: "jira:BILL:ticket:BILL-1421",

        fromSource: "github",
        toSource: "ticket_tracker",

        method: "jira_key",

        matchedReference: "BILL-1421",

        confidence: "high",
      },
    ],

    confidence: "high",
  },
];

// ---------------------------------------------
// Semantic decisions
// ---------------------------------------------

const semanticDecisions = [
  {
    decision: "related" as const,

    recordIds: [
      "jira:BILL:ticket:BILL-1398",
      "slack:C123:message:1",
    ],

    confidence: "medium" as const,

    rationale: "Both discuss Hindi translations for reports.",
  },

  {
    decision: "uncertain" as const,

    recordIds: [
      "jira:BILL:ticket:BILL-1500",
      "slack:C123:message:2",
    ],

    confidence: "low" as const,

    rationale: "Both mention invoice printing, but the relationship is unclear.",
  },

  {
    decision: "not_related" as const,

    recordIds: [
      "github:acme/billing:commit:abcdef123456",
      "slack:C123:message:3",
    ],

    confidence: "low" as const,

    rationale: "Database indexing and PDF rendering are different changes.",
  },
];

// ---------------------------------------------
// Run Analysis Unit Builder
// ---------------------------------------------

const result = buildAnalysisUnits({
  records,
  deterministicGroups,
  semanticDecisions,
  maxUnits: 20,
});

// ---------------------------------------------
// Helpers
// ---------------------------------------------

function findUnit(recordId: string) {
  return result.units.find(
    (unit) => unit.recordIds.includes(recordId)
  );
}

function sameUnit(a: string, b: string): boolean {
  return findUnit(a)?.id === findUnit(b)?.id;
}

// ---------------------------------------------
// Test 1: Deterministic merge
// ---------------------------------------------

assert.equal(
  sameUnit(
    "jira:BILL:ticket:BILL-1421",
    "github:acme/billing:pull_request:882"
  ),
  true,
  "Deterministic records should share an analysis unit."
);

console.log("PASS: Deterministic records merged.");

// ---------------------------------------------
// Test 2: Semantic RELATED merge
// ---------------------------------------------

assert.equal(
  sameUnit(
    "jira:BILL:ticket:BILL-1398",
    "slack:C123:message:1"
  ),
  true,
  "Related semantic records should share an analysis unit."
);

console.log("PASS: Semantic related records merged.");

// ---------------------------------------------
// Test 3: UNCERTAIN does not merge
// ---------------------------------------------

assert.equal(
  sameUnit(
    "jira:BILL:ticket:BILL-1500",
    "slack:C123:message:2"
  ),
  false,
  "Uncertain records must remain separate."
);

console.log("PASS: Uncertain records remained separate.");

// Verify uncertain relationship is visible from both units.
const uncertainA = findUnit("jira:BILL:ticket:BILL-1500");
const uncertainB = findUnit("slack:C123:message:2");

assert.ok(uncertainA);
assert.ok(uncertainB);

assert.ok(
  uncertainA.relationships.some(
    (relationship) => relationship.type === "uncertain"
  )
);

assert.ok(
  uncertainB.relationships.some(
    (relationship) => relationship.type === "uncertain"
  )
);

console.log("PASS: Uncertain relationship preserved.");

// ---------------------------------------------
// Test 4: NOT RELATED does not merge
// ---------------------------------------------

assert.equal(
  sameUnit(
    "github:acme/billing:commit:abcdef123456",
    "slack:C123:message:3"
  ),
  false,
  "Not-related records must remain separate."
);

console.log("PASS: Unrelated records remained separate.");

// ---------------------------------------------
// Test 5: No records lost
// ---------------------------------------------

const allUnitRecordIds = new Set(
  result.units.flatMap((unit) => unit.recordIds)
);

assert.equal(
  allUnitRecordIds.size,
  records.length,
  "All records should appear in an analysis unit."
);

console.log("PASS: All records preserved.");

// ---------------------------------------------
// Test 6: Unit limits
// ---------------------------------------------

const limitedResult = buildAnalysisUnits({
  records,
  deterministicGroups,
  semanticDecisions,
  maxUnits: 2,
});

assert.equal(limitedResult.totalUnits, 6);
assert.equal(limitedResult.units.length, 2);
assert.equal(limitedResult.omittedUnits, 4);

console.log("PASS: Analysis unit limits work.");

// ---------------------------------------------
// Final result
// ---------------------------------------------

console.log("\n========== ANALYSIS UNIT TEST ==========");

console.log(
  JSON.stringify(
    {
      totalRecords: records.length,
      totalUnits: result.totalUnits,
      selectedUnits: result.units.length,

      units: result.units.map((unit) => ({
        id: unit.id,
        recordIds: unit.recordIds,
        relationshipTypes: unit.relationships.map(
          (relationship) => relationship.type
        ),
        omittedRecordCount: unit.omittedRecordCount,
      })),
    },
    null,
    2
  )
);

console.log("\nAll analysis unit tests passed!");
