import type { EvidenceRecord } from "#subagents/data_collectors/lib/normalization/types.js";
import type { CorrelationResult } from "./types";

export interface CandidateRecord {
    id: string;
    source: string;
    kind: string;
    title: string;
    description: string;
    context: string;
    url: string | null;
    createdAt: string | null;
    updatedAt: string | null;
}

export interface CorrelationCandidate {
    candidateId: string;
    lexicalScore: number;
    sharedTerms: string[];

    left: CandidateRecord;
    right: CandidateRecord;
}

const STOP_WORDS = new Set([
    "this", "that", "with", "from", "have", "been",
    "were", "will", "would", "could", "should",
    "they", "them", "their", "then", "than",
    "when", "where", "what", "which", "into",
    "some", "more", "about", "also", "only",
    "using", "used", "being", "added", "make",
    "made", "update", "updated", "changes",
    "change", "fixed", "fix", "support",
    "feature", "features", "issue", "test",
    "tests", "code", "work", "working",
    "implementation", "implement", "add","for",
]);

function getTokens(text: string): Set<string> {
    return new Set(
        (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
            .map((token) => {
                // Basic plural normalization.
                if (token.length > 5 && token.endsWith("ies")) {
                    return token.slice(0, -3) + "y";
                }

                if (token.length > 4 && token.endsWith("s")) {
                    return token.slice(0, -1);
                }

                return token;
            })
            .filter(
                (token) =>
                    token.length >= 3 &&
                    !STOP_WORDS.has(token)
            )
    );
}

function extractContext(
    value: unknown,
    maxChars = 1200
): string {
    const output: string[] = [];

    function visit(node: unknown, depth: number): void {
        if (output.join("").length >= maxChars || depth > 8) {
            return;
        }

        if (typeof node === "string") {
            output.push(node);
            return;
        }

        if (Array.isArray(node)) {
            for (const item of node) {
                visit(item, depth + 1);
            }
            return;
        }

        if (typeof node !== "object" || node === null) {
            return;
        }

        for (const [key, child] of Object.entries(node)) {
            if (
                ["patch", "raw", "avatarUrl", "email", "url"]
                    .includes(key)
            ) {
                continue;
            }

            visit(child, depth + 1);
        }
    }

    visit(value, 0);

    return output.join("\n").slice(0, maxChars);
}

function toCandidateRecord(
    record: EvidenceRecord
): CandidateRecord {
    return {
        id: record.id,
        source: record.source,
        kind: record.kind,
        title: record.title,
        description: (record.description ?? "").slice(0, 1000),
        context: extractContext(record.content),
        url: record.url,

        createdAt: record.timestamps.createdAt,
        updatedAt: record.timestamps.updatedAt,
    };
}

function hash(value: string): string {
    let result = 2166136261;

    for (let i = 0; i < value.length; i++) {
        result ^= value.charCodeAt(i);
        result = Math.imul(result, 16777619);
    }

    return (result >>> 0).toString(16);
}

export function buildCorrelationCandidates(
    records: EvidenceRecord[],
    deterministic: CorrelationResult,
    maxCandidates = 20,
    maxPerRecord = 3
): CorrelationCandidate[] {
    const groupedByRecord = new Map<string, string>();

    for (const group of deterministic.groups) {
        for (const id of group.recordIds) {
            groupedByRecord.set(id, group.id);
        }
    }

    const existingPairs = new Set(
        deterministic.groups
            .flatMap((group) => group.edges)
            .map((edge) =>
                [edge.fromRecordId, edge.toRecordId]
                    .sort()
                    .join("|")
            )
    );

    const prepared = records.map((record) => ({
        record,
        candidate: toCandidateRecord(record),

        tokens: getTokens(
            [
                record.title,
                record.description ?? "",
                extractContext(record.content),
            ].join(" ")
        ),

        titleTokens: getTokens(record.title),
    }));

    const possible: CorrelationCandidate[] = [];

    for (let i = 0; i < prepared.length; i++) {
        for (let j = i + 1; j < prepared.length; j++) {
            const a = prepared[i];
            const b = prepared[j];

            if (a.record.kind === "release" || b.record.kind === "release") continue;

            // Only compare different sources.
            if (a.record.source === b.record.source) continue;

            // Skip records already in the same deterministic group.
            const groupA = groupedByRecord.get(a.record.id);
            const groupB = groupedByRecord.get(b.record.id);

            if (groupA && groupA === groupB) continue;

            const pairKey = [
                a.record.id,
                b.record.id,
            ].sort().join("|");

            if (existingPairs.has(pairKey)) continue;

            const shared = [...a.tokens]
                .filter((token) => b.tokens.has(token));

            // One distinctive term is sufficient for candidate
            // generation; two ordinary terms also qualify.
            const distinctive = shared.some(
                (term) => term.length >= 6
            );

            if (shared.length < 2 && !distinctive) continue;

            const union = new Set([
                ...a.tokens,
                ...b.tokens,
            ]);

            const jaccard =
                shared.length / Math.max(1, union.size);

            const sharedTitleTerms = shared.filter(
                (term) =>
                    a.titleTokens.has(term) &&
                    b.titleTokens.has(term)
            );

            const score =
                jaccard +
                (sharedTitleTerms.length > 0 ? 0.15 : 0) +
                (distinctive ? 0.05 : 0);

            const sortedIds = [
                a.record.id,
                b.record.id,
            ].sort();

            possible.push({
                candidateId: `candidate-${hash(sortedIds.join("|"))}`,

                lexicalScore: Number(score.toFixed(3)),

                sharedTerms: shared.sort(
                    (x, y) => y.length - x.length
                ).slice(0, 10),

                left: a.candidate,
                right: b.candidate,
            });
        }
    }

    possible.sort(
        (a, b) => b.lexicalScore - a.lexicalScore
    );

    // Limit the number of candidates each record appears in.
    const counts = new Map<string, number>();
    const selected: CorrelationCandidate[] = [];

    for (const candidate of possible) {
        const leftCount = counts.get(candidate.left.id) ?? 0;
        const rightCount = counts.get(candidate.right.id) ?? 0;

        if (
            leftCount >= maxPerRecord ||
            rightCount >= maxPerRecord
        ) {
            continue;
        }

        selected.push(candidate);

        counts.set(candidate.left.id, leftCount + 1);
        counts.set(candidate.right.id, rightCount + 1);

        if (selected.length >= maxCandidates) break;
    }

    return selected;
}
