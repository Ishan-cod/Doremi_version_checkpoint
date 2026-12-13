import type {
    EvidenceRecord,
    EvidenceActor,
    EvidenceScope,
} from "#subagents/data_collectors/lib/normalization/types.js";

import type {
    EvidenceGroup,
} from "../correlation/types";
import { extractReferences } from "../correlation/extract_references";

import type {
    AnalysisUnit,
    CompactEvidenceRecord,
    AnalysisRelationship,
} from "./types";

interface SemanticDecision {
    decision: "related" | "not_related" | "uncertain";

    recordIds: string[];

    confidence: "low" | "medium";

    rationale: string;
}

const MAX_RECORDS_PER_UNIT = 8;
const HIGH_SIGNAL_RECORD_PATTERN = /(?:^|[^a-z0-9])(?:pro|plan(?:[-_ ]limited)?|beta(?:[-_ ]limited)?|rollback|roll[-_ ]?back|revert(?:ed|ing)?|flag|moved|menu|action|shipped|live|deployed|breaking|customer)(?=$|[^a-z0-9])/i;

function signalPriority(value: unknown): number {
    const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
    const matches = text.match(new RegExp(HIGH_SIGNAL_RECORD_PATTERN.source, "gi"));
    return matches?.length ?? 0;
}

function prioritizeSignalText(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    const parts = value.split(/(?<=\n)|(?<=[.!?])\s+/).filter(Boolean);
    const ranked = parts
        .map((part, index) => ({ part, index, priority: signalPriority(part) }))
        .sort((a, b) => b.priority - a.priority || a.index - b.index);
    let output = "";
    for (const { part } of ranked) {
        const separator = output ? " " : "";
        const remaining = maxLength - output.length - separator.length;
        if (remaining <= 0) break;
        let selected = part;
        if (selected.length > remaining) {
            if (!HIGH_SIGNAL_RECORD_PATTERN.test(selected)) continue;
            const signalIndex = selected.search(HIGH_SIGNAL_RECORD_PATTERN);
            const start = Math.max(0, signalIndex - Math.min(100, Math.floor(remaining / 4)));
            selected = selected.slice(start, start + remaining);
        }
        output += separator + selected;
    }
    return output || value.slice(0, maxLength);
}

// --------------------------------------------------
// Utilities
// --------------------------------------------------

function hash(value: string): string {
    let result = 2166136261;

    for (let i = 0; i < value.length; i++) {
        result ^= value.charCodeAt(i);
        result = Math.imul(result, 16777619);
    }

    return (result >>> 0).toString(16);
}

function compactValue(
    value: unknown,
    depth = 0
): unknown {
    if (depth > 5) {
        return "[depth limit]";
    }

    if (typeof value === "string") {
        return prioritizeSignalText(value, 800);
    }

    if (
        value === null ||
        typeof value === "number" ||
        typeof value === "boolean"
    ) {
        return value;
    }

    if (Array.isArray(value)) {
        const result = [...value]
            .sort((a, b) => signalPriority(b) - signalPriority(a))
            .slice(0, 8)
            .map((item) => compactValue(item, depth + 1));

        if (value.length > 8) {
            result.push(
                `[${value.length - 8} more items omitted]`
            );
        }

        return result;
    }

    if (typeof value === "object") {
        const source = value as Record<string, unknown>;

        const output: Record<string, unknown> = {};

        let count = 0;

        const entries = Object.entries(source)
            .filter(([key]) => !["raw", "patch", "avatarUrl", "email", "blocks"].includes(key))
            .map(([key, child], index) => ({ key, child, index }))
            .sort((a, b) => signalPriority(b.child) - signalPriority(a.child) || a.index - b.index);

        for (const { key, child } of entries) {
            if (count >= 20) {
                break;
            }

            output[key] = compactValue(
                child,
                depth + 1
            );

            count++;
        }

        return output;
    }

    return null;
}

// --------------------------------------------------
// Evidence compaction
// --------------------------------------------------

function compactRecord(
    record: EvidenceRecord
): CompactEvidenceRecord {
    return {
        id: record.id,

        source: record.source,
        kind: record.kind,

        scope: record.scope,

        externalId: record.externalId,

        title: record.title,

        description:
            record.description
                ? prioritizeSignalText(record.description, 2500)
                : null,

        url: record.url,

        author: record.author,

        providerStatus: record.providerStatus,

        labels: record.labels.slice(0, 20),

        timestamps: record.timestamps,

        lifecycle: record.lifecycle,

        content: compactValue(
            record.content
        ) as Record<string, unknown>,
    };
}

// --------------------------------------------------
// Analysis prioritization
// --------------------------------------------------

function recordPriority(
    record: EvidenceRecord
): number {
    const signalBoost = signalPriority({
        title: record.title,
        description: record.description,
        labels: record.labels,
        content: record.content,
    }) * 100;
    let basePriority: number;
    if (record.kind === "release") return 60 + signalBoost;
    switch (record.kind) {
        case "ticket":
            basePriority = 50;
            break;

        case "pull_request":
            basePriority = 45;
            break;

        case "message":
            basePriority = 40;
            break;

        case "issue":
            basePriority = 30;
            break;

        case "commit":
            basePriority = 20;
            break;

        default:
            basePriority = 0;
    }
    return basePriority + signalBoost;
}

function unitPriority(
    records: EvidenceRecord[]
): number {
    const sources = new Set(
        records.map((record) => record.source)
    );

    const hasPR = records.some(
        (record) => record.kind === "pull_request"
    );

    const hasTicket = records.some(
        (record) => record.kind === "ticket"
    );

    const hasSlack = records.some(
        (record) => record.kind === "message"
    );

    return (
        sources.size * 100 +
        records.length * 5 +
        (hasTicket ? 15 : 0) +
        (hasPR ? 10 : 0) +
        (hasSlack ? 5 : 0)
    );
}

// --------------------------------------------------
// Relationship deduplication
// --------------------------------------------------

function relationshipKey(
    relationship: AnalysisRelationship
): string {
    const pair = [
        relationship.fromRecordId,
        relationship.toRecordId,
    ].sort();

    return [
        ...pair,
        relationship.type,
        relationship.method,
        relationship.reference ?? "",
    ].join("|");
}

// --------------------------------------------------
// Main Analysis Unit Builder
// --------------------------------------------------

export function buildAnalysisUnits({
    records,
    deterministicGroups,
    semanticDecisions,
    maxUnits = 20,
}: {
    records: EvidenceRecord[];

    deterministicGroups: EvidenceGroup[];

    semanticDecisions: SemanticDecision[];

    maxUnits?: number;
}) {

    // ================================================
    // 1. Validate records
    // ================================================

    const recordIdSet = new Set<string>();

    for (const record of records) {
        if (!record.id) {
            throw new Error(
                "Evidence record is missing its ID."
            );
        }

        if (recordIdSet.has(record.id)) {
            throw new Error(
                `Duplicate evidence record ID: ${record.id}`
            );
        }

        recordIdSet.add(record.id);
    }

    const releaseRecords = records.filter((record) => record.kind === "release");
    const nonReleaseRecords = records.filter((record) => record.kind !== "release");
    const githubRepositories = new Set(
        records
            .filter((record) => record.source === "github")
            .map((record) =>
                (record.scope?.id ?? record.repository ?? "").toLowerCase()
            )
            .filter(Boolean)
    );
    const knownCommitShas = records
        .filter((record) => record.source === "github" && record.kind === "commit")
        .map((record) => record.externalId.toLowerCase());
    const referencesByRecord = new Map(
        records.map((record) => [
            record.id,
            extractReferences(record, githubRepositories, knownCommitShas),
        ])
    );

    // ================================================
    // 2. Initialize Union-Find
    // ================================================

    const parent = records.map(
        (_, index) => index
    );

    const indexById = new Map(
        records.map((record, index) => [
            record.id,
            index,
        ])
    );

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

    // ================================================
    // 3. Connect deterministic evidence groups
    // ================================================

    for (const group of deterministicGroups) {
        if (!Array.isArray(group.recordIds)) {
            throw new Error(
                `Invalid deterministic group "${group.id}": recordIds must be an array.`
            );
        }

        if (!Array.isArray(group.edges)) {
            throw new Error(
                `Invalid deterministic group "${group.id}": edges must be an array.`
            );
        }

        const indexes = group.recordIds
            .map((id) => indexById.get(id))
            .filter(
                (index): index is number =>
                    index !== undefined && records[index].kind !== "release"
            );

        if (indexes.length < 2) {
            continue;
        }

        const first = indexes[0];

        for (const next of indexes.slice(1)) {
            union(first, next);
        }
    }

    // ================================================
    // 4. Connect semantic decisions marked RELATED
    // ================================================

    for (const decision of semanticDecisions) {

        // NOT RELATED and UNCERTAIN must never merge.
        if (decision.decision !== "related") {
            continue;
        }

        if (decision.recordIds.length !== 2) {
            continue;
        }

        const [first, second] = decision.recordIds;

        const firstIndex = indexById.get(first);
        const secondIndex = indexById.get(second);

        if (
            firstIndex === undefined ||
            secondIndex === undefined ||
            records[firstIndex].kind === "release" ||
            records[secondIndex].kind === "release"
        ) {
            continue;
        }

        union(firstIndex, secondIndex);
    }

    // ================================================
    // 5. Build connected components
    // ================================================

    const components = new Map<
        number,
        EvidenceRecord[]
    >();

    nonReleaseRecords.forEach((record) => {
        const index = indexById.get(record.id)!;
        const root = find(index);

        const group = components.get(root) ?? [];

        group.push(record);

        components.set(root, group);
    });

    const componentPlans = [...components.values()].map((component) => {
        const componentReferenceOwners = new Map(
            component.flatMap((record) =>
                (referencesByRecord.get(record.id) ?? []).map((reference) => [
                    reference.key,
                    { record, reference },
                ] as const)
            )
        );
        const attachedReleases: EvidenceRecord[] = [];
        const releaseRelationships: AnalysisRelationship[] = [];

        for (const release of releaseRecords) {
            const sharedReference = (referencesByRecord.get(release.id) ?? [])
                .map((reference) => ({
                    reference,
                    componentMatch: componentReferenceOwners.get(reference.key),
                }))
                .find((match) => match.componentMatch !== undefined);

            if (!sharedReference?.componentMatch) continue;

            attachedReleases.push(release);
            releaseRelationships.push({
                fromRecordId: release.id,
                toRecordId: sharedReference.componentMatch.record.id,
                type: "deterministic",
                method: "release_reference",
                reference: sharedReference.reference.value,
                confidence:
                    sharedReference.reference.confidence === "high" &&
                    sharedReference.componentMatch.reference.confidence === "high"
                        ? "high"
                        : "medium",
            });
        }

        return {
            records: [...component, ...attachedReleases],
            releaseRecords: attachedReleases,
            releaseRelationships,
        };
    });

    const matchedReleaseIds = new Set(
        componentPlans.flatMap((plan) => plan.releaseRecords.map((record) => record.id))
    );
    for (const release of releaseRecords) {
        if (matchedReleaseIds.has(release.id)) continue;
        componentPlans.push({
            records: [release],
            releaseRecords: [release],
            releaseRelationships: [],
        });
    }

    // ================================================
    // 6. Build analysis units
    // ================================================

    const units: Array<{
        unit: AnalysisUnit;
        sourceRecords: EvidenceRecord[];
    }> = [];

    for (const componentPlan of componentPlans) {
        const component = componentPlan.records;

        const ids = new Set(
            component.map((record) => record.id)
        );

        const relationships: AnalysisRelationship[] = [];

        const relationshipKeys = new Set<string>();

        function addRelationship(
            relationship: AnalysisRelationship
        ): void {
            const key = relationshipKey(relationship);

            if (relationshipKeys.has(key)) {
                return;
            }

            relationshipKeys.add(key);

            relationships.push(relationship);
        }

        // ----------------------------------------------
        // 6A. Deterministic relationships
        // ----------------------------------------------

        for (const group of deterministicGroups) {
            for (const edge of group.edges) {

                if (
                    !ids.has(edge.fromRecordId) ||
                    !ids.has(edge.toRecordId)
                ) {
                    continue;
                }

                addRelationship({
                    fromRecordId: edge.fromRecordId,

                    toRecordId: edge.toRecordId,

                    type: "deterministic",

                    method: edge.method,

                    reference: edge.matchedReference,

                    confidence: edge.confidence,
                });
            }
        }

        for (const relationship of componentPlan.releaseRelationships) {
            addRelationship(relationship);
        }

        // ----------------------------------------------
        // 6B. LLM semantic relationships
        // ----------------------------------------------

        for (const decision of semanticDecisions) {

            if (decision.decision === "not_related") {
                continue;
            }

            if (decision.recordIds.length !== 2) {
                continue;
            }

            const [first, second] = decision.recordIds;

            // UNCERTAIN relationships are preserved,
            // but never merge separate analysis units.
            if (decision.decision === "uncertain") {

                if (
                    !ids.has(first) &&
                    !ids.has(second)
                ) {
                    continue;
                }

                addRelationship({
                    fromRecordId: first,

                    toRecordId: second,

                    type: "uncertain",

                    method: "llm_semantic",

                    reference: null,

                    confidence: decision.confidence,

                    rationale: decision.rationale,
                });

                continue;
            }

            // RELATED records should already belong
            // to the same connected component.
            if (
                !ids.has(first) ||
                !ids.has(second)
            ) {
                continue;
            }

            addRelationship({
                fromRecordId: first,

                toRecordId: second,

                type: "semantic",

                method: "llm_semantic",

                reference: null,

                confidence: decision.confidence,

                rationale: decision.rationale,
            });
        }

        // ----------------------------------------------
        // 6C. Select evidence records for the LLM
        // ----------------------------------------------

        const prioritizedRecords = [...component]
            .sort((a, b) => {
                return (
                    recordPriority(b) -
                    recordPriority(a)
                );
            });

        const selectedRecords = componentPlan.releaseRecords.slice(0, MAX_RECORDS_PER_UNIT);
        const selectedRecordIds = new Set(selectedRecords.map((record) => record.id));
        const sourceDiverseRecords = new Map<string, EvidenceRecord>();
        for (const record of prioritizedRecords) {
            if (!selectedRecordIds.has(record.id) && !sourceDiverseRecords.has(record.source)) {
                sourceDiverseRecords.set(record.source, record);
            }
        }
        for (const record of [...sourceDiverseRecords.values()]
            .sort((a, b) => recordPriority(b) - recordPriority(a))
        ) {
            if (selectedRecords.length >= MAX_RECORDS_PER_UNIT) break;
            selectedRecords.push(record);
            selectedRecordIds.add(record.id);
        }
        for (const record of prioritizedRecords) {
            if (selectedRecords.length >= MAX_RECORDS_PER_UNIT) break;
            if (!selectedRecordIds.has(record.id)) {
                selectedRecords.push(record);
                selectedRecordIds.add(record.id);
            }
        }

        const recordIds = component.map(
            (record) => record.id
        );

        const sortedIds = [...recordIds].sort();

        const unit: AnalysisUnit = {
            id: `change-${hash(
                sortedIds.join("|")
            )}`,

            // Retain IDs for every record, even if
            // some evidence is omitted from the LLM input.
            recordIds,

            evidence: selectedRecords.map(
                compactRecord
            ),

            relationships,

            omittedRecordCount:
                component.length - selectedRecords.length,
        };

        units.push({
            unit,
            sourceRecords: component,
        });
    }

    // ================================================
    // 7. Prioritize analysis units
    // ================================================

    units.sort((a, b) => {
        const score =
            unitPriority(b.sourceRecords) -
            unitPriority(a.sourceRecords);

        return (
            score ||
            a.unit.id.localeCompare(b.unit.id)
        );
    });

    // ================================================
    // 8. Apply analysis limit
    // ================================================

    const safeMaxUnits = Number.isInteger(maxUnits)
        ? Math.max(0, maxUnits)
        : 20;

    const selected = units.slice(
        0,
        safeMaxUnits
    );

    const omitted = units.slice(
        safeMaxUnits
    );

    // ================================================
    // 9. Return result
    // ================================================

    return {
        units: selected.map(
            (item) => item.unit
        ),

        totalUnits: units.length,

        omittedUnits: omitted.length,

        omittedUnitIds: omitted.map(
            (item) => item.unit.id
        ),
    };
}
