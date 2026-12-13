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

function makeRecord(
  source: EvidenceRecord["source"],
  kind: EvidenceRecord["kind"],
  scope: EvidenceRecord["scope"],
  externalId: string,
  title: string,
  description: string,
  url: string | null = null,
  content: Record<string, unknown> = {},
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
    url,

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

    content,

    provenance: {
      provider: source,
      apiUrl: null,
      collectedAt: new Date().toISOString(),
    },
  };
}

const records: EvidenceRecord[] = [
  makeRecord(
    "ticket_tracker",
    "ticket",
    {
      type: "project",
      id: "BILL",
      name: "BILL",
    },
    "BILL-1421",
    "E-invoice IRN generation",
    "Implement E-invoice generation for billing customers.",
    "https://example.atlassian.net/browse/BILL-1421",
    {
      comments: {
        items: [
          {
            body: "Initially available to Pro customers only.",
          },
        ],
      },
    },
  ),

  makeRecord(
    "github",
    "pull_request",
    {
      type: "repository",
      id: "acme/billing",
      name: "acme/billing",
    },
    "acme/billing#882",
    "Implement E-invoice generation",
    "Implements BILL-1421.",
    "https://github.com/acme/billing/pull/882",
  ),

  makeRecord(
    "slack",
    "message",
    {
      type: "channel",
      id: "C123",
      name: "product",
    },
    "C123:1700000000.123456",
    "E-invoice availability",
    "BILL-1421 is initially available to Pro customers. See PR #882.",
  ),

  makeRecord(
    "slack",
    "message",
    {
      type: "channel",
      id: "C123",
      name: "product",
    },
    "C123:1700000000.999999",
    "Invoice export discussion",
    "The new electronic invoice generation is ready for testing."
  ),
];

const result = correlateEvidence(records);

const candidates = buildCorrelationCandidates(
  records,
  result,
  20,
  3
);

console.log("\nSemantic candidates:");
console.log(JSON.stringify(candidates, null, 2));

console.log(
  JSON.stringify(result, null, 2)
);

// Three records should form exactly one evidence group.
assert.equal(result.groups.length, 1);

assert.equal(
  result.groups[0].recordIds.length,
  3
);

// At least two cross-source relationships should exist.
assert.ok(result.groups[0].edges.length >= 2);

assert.equal(result.statistics.unmatched, 0);

console.log("\nCorrelation test passed!");