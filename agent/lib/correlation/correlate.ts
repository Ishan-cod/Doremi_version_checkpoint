import type {
  EvidenceRecord,
} from "#subagents/data_collectors/lib/normalization/types.js";

import type {
  CorrelationEdge,
  CorrelationResult,
  EvidenceGroup,
} from "./types";

import {
  extractReferences,
} from "./extract_references";

function createGroupId(recordIds: string[]): string {
  const value = [...recordIds].sort().join("|");

  // Deterministic FNV-1a hash.
  let hash = 2166136261;

  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return `correlation-${(hash >>> 0).toString(16)}`;
}

export function correlateEvidence(
  records: EvidenceRecord[]
): CorrelationResult {
  const githubRepositories = new Set(
    records
      .filter((record) => record.source === "github")
      .map((record) =>
        (record.scope?.id ?? record.repository ?? "").toLowerCase()
      )
      .filter(Boolean)
  );

  const knownCommitShas = records
    .filter(
      (record) =>
        record.source === "github" &&
        record.kind === "commit"
    )
    .map((record) => record.externalId.toLowerCase());

  // Detect ambiguous duplicate record IDs.
  const recordIdSet = new Set<string>();

  for (const record of records) {
    if (recordIdSet.has(record.id)) {
      throw new Error(
        `Duplicate evidence record ID: ${record.id}`
      );
    }

    recordIdSet.add(record.id);
  }

  // Reference -> records containing that reference.
  const referenceIndex = new Map<
    string,
    Array<{
      index: number;
      method: any;
      value: string;
      confidence: any;
    }>
  >();

  for (let index = 0; index < records.length; index++) {
    const record = records[index];

    const references = extractReferences(
      record,
      githubRepositories,
      knownCommitShas
    );

    for (const reference of references) {
      const existing =
        referenceIndex.get(reference.key) ?? [];

      existing.push({
        index,
        method: reference.method,
        value: reference.value,
        confidence: reference.confidence,
      });

      referenceIndex.set(reference.key, existing);
    }
  }

  // Generate cross-source edges.
  const edges: CorrelationEdge[] = [];

  const edgeSet = new Set<string>();

  let referencesMatched = 0;

  for (const [referenceKey, matches] of referenceIndex) {
    if (matches.length < 2) continue;

    referencesMatched++;

    for (let i = 0; i < matches.length; i++) {
      for (let j = i + 1; j < matches.length; j++) {
        const first = matches[i];
        const second = matches[j];

        const firstRecord = records[first.index];
        const secondRecord = records[second.index];

        if (firstRecord.kind === "release" || secondRecord.kind === "release") {
          continue;
        }

        // This phase only handles cross-source relationships.
        if (firstRecord.source === secondRecord.source) {
          continue;
        }

        if (firstRecord.id === secondRecord.id) {
          continue;
        }

        const [from, to] = [
          firstRecord,
          secondRecord,
        ].sort((a, b) =>
          a.id.localeCompare(b.id)
        );

        const edgeKey = [
          from.id,
          to.id,
          referenceKey,
        ].join("|");

        if (edgeSet.has(edgeKey)) continue;

        edgeSet.add(edgeKey);

        // Use the weaker confidence when either reference is medium.
        const supportingReference =
          first.confidence === "medium"
            ? first
            : second.confidence === "medium"
              ? second
              : first;

        const confidence =
          first.confidence === "medium" ||
            second.confidence === "medium"
            ? "medium"
            : "high";

        edges.push({
          fromRecordId: from.id,
          toRecordId: to.id,

          fromSource: from.source,
          toSource: to.source,

          method: supportingReference.method,

          matchedReference: supportingReference.value,

          confidence,
        });
      }
    }
  }

  // Union-Find for connected components.
  const parent = records.map((_, index) => index);

  function find(index: number): number {
    if (parent[index] !== index) {
      parent[index] = find(parent[index]);
    }

    return parent[index];
  }

  function union(a: number, b: number): void {
    const rootA = find(a);
    const rootB = find(b);

    if (rootA !== rootB) {
      parent[rootB] = rootA;
    }
  }

  const indexById = new Map(
    records.map((record, index) => [
      record.id,
      index,
    ])
  );

  for (const edge of edges) {
    const from = indexById.get(edge.fromRecordId);
    const to = indexById.get(edge.toRecordId);

    if (from === undefined || to === undefined) continue;

    union(from, to);
  }

  // Collect connected components.
  const components = new Map<number, Set<string>>();

  for (const edge of edges) {
    const fromIndex = indexById.get(edge.fromRecordId)!;
    const root = find(fromIndex);

    if (!components.has(root)) {
      components.set(root, new Set());
    }

    const group = components.get(root)!;

    group.add(edge.fromRecordId);
    group.add(edge.toRecordId);
  }

  const groups: EvidenceGroup[] = [];

  for (const recordIds of components.values()) {
    const ids = [...recordIds].sort();

    const groupEdges = edges.filter(
      (edge) =>
        recordIds.has(edge.fromRecordId) &&
        recordIds.has(edge.toRecordId)
    );

    const sources = [
      ...new Set(
        ids.map(
          (id) => records[indexById.get(id)!].source
        )
      ),
    ].sort();

    if (sources.length < 2) continue;

    groups.push({
      id: createGroupId(ids),

      recordIds: ids,

      sources,

      edges: groupEdges,

      confidence: groupEdges.every(
        (edge) => edge.confidence === "high"
      )
        ? "high"
        : "medium",
    });
  }

  // Any record not connected to another source is unmatched.
  const matchedIds = new Set(
    groups.flatMap((group) => group.recordIds)
  );

  const unmatchedRecordIds = records
    .filter((record) => !matchedIds.has(record.id))
    .map((record) => record.id);

  groups.sort((a, b) => a.id.localeCompare(b.id));

  return {
    groups,

    unmatchedRecordIds,

    statistics: {
      recordsConsidered: records.length,

      recordsMatched: matchedIds.size,

      unmatched: unmatchedRecordIds.length,

      edges: edges.length,

      groups: groups.length,

      referencesFound: referenceIndex.size,

      referencesMatched,
    },
  };
}
