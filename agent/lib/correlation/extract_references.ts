import type {
    EvidenceRecord,
} from "#subagents/data_collectors/lib/normalization/types.js";

import type {
    MatchMethod,
    MatchConfidence,
} from "./types";

export interface ExtractedReference {
    key: string;
    value: string;
    method: MatchMethod;
    confidence: MatchConfidence;
}

const JIRA_KEY_REGEX =
    /\b[A-Z][A-Z0-9_]{0,19}-\d+\b/g;

const GITHUB_URL_REGEX =
    /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(pull|issues)\/(\d+)/gi;

const GITHUB_REPO_REFERENCE_REGEX =
    /\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)\b/g;

const GITHUB_PR_REFERENCE_REGEX =
    /\b(?:PR|pull request)\s*#(\d+)\b/gi;

const GITHUB_COMMIT_URL_REGEX =
    /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/commit\/([a-f0-9]{7,40})/gi;

const SHA_REGEX =
    /\b[a-f0-9]{7,40}\b/gi;

const IGNORED_KEYS = new Set([
    "raw",
    "email",
    "avatarUrl",
    "collectedAt",
    "createdAt",
    "updatedAt",
    "closedAt",
    "mergedAt",
    "authoredAt",
    "committedAt",
]);

function collectStrings(
    value: unknown,
    output: string[],
    depth = 0
): void {
    if (output.join("").length > 80_000 || depth > 12) {
        return;
    }

    if (typeof value === "string") {
        output.push(value);
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            collectStrings(item, output, depth + 1);
        }
        return;
    }

    if (typeof value !== "object" || value === null) {
        return;
    }

    for (const [key, child] of Object.entries(value)) {
        if (IGNORED_KEYS.has(key)) continue;

        collectStrings(child, output, depth + 1);
    }
}
function addReference(
    references: Map<string, ExtractedReference>,
    reference: ExtractedReference
): void {
    const existing = references.get(reference.key);

    // Preserve the strongest matching method.
    if (
        !existing ||
        (
            existing.confidence === "medium" &&
            reference.confidence === "high"
        )
    ) {
        references.set(reference.key, reference);
    }
}

export function extractReferences(
    record: EvidenceRecord,
    githubRepositories: Set<string>,
    knownCommitShas: string[]
): ExtractedReference[] {
    const references = new Map<string, ExtractedReference>();

    const textParts: string[] = [
        record.title,
        record.description ?? "",
        record.url ?? "",
    ];

    collectStrings(record.content, textParts);

    const text = textParts.join("\n");

    // 1. Jira issue keys.
    for (const match of text.matchAll(JIRA_KEY_REGEX)) {
        const key = match[0].toUpperCase();

        addReference(references, {
            key: `jira:${key}`,
            value: key,
            method: "jira_key",
            confidence: "high",
        });
    }

    if (record.source === "ticket_tracker") {
        const jiraKey = record.externalId.match(
            /^[A-Z][A-Z0-9_]{0,19}-\d+$/
        )?.[0];

        if (jiraKey) {
            addReference(references, {
                key: `jira:${jiraKey}`,
                value: jiraKey,
                method: "jira_key",
                confidence: "high",
            });
        }
    }

    // 2. GitHub PR and issue URLs.
    for (const match of text.matchAll(GITHUB_URL_REGEX)) {
        const repository = `${match[1]}/${match[2]}`.toLowerCase();

        const number = match[4];

        addReference(references, {
            key: `github-item:${repository}#${number}`,
            value: `${repository}#${number}`,
            method: "github_url",
            confidence: "high",
        });
    }

    // 3. Explicit owner/repository#number references.
    for (const match of text.matchAll(GITHUB_REPO_REFERENCE_REGEX)) {
        const repository = match[1].toLowerCase();

        const number = match[2];

        addReference(references, {
            key: `github-item:${repository}#${number}`,
            value: `${repository}#${number}`,
            method: "github_repo_reference",
            confidence: "high",
        });
    }

    // 4. Explicit PR #number references.
    // Only resolve these when exactly one GitHub repository
    // exists in the collection.
    if (githubRepositories.size === 1) {
        const repository = [...githubRepositories][0];

        for (const match of text.matchAll(GITHUB_PR_REFERENCE_REGEX)) {
            const number = match[1];

            addReference(references, {
                key: `github-item:${repository}#${number}`,
                value: `PR #${number}`,
                method: "github_pr_reference",
                confidence: "medium",
            });
        }
    }

    // 5. GitHub commit URLs.
    for (const match of text.matchAll(GITHUB_COMMIT_URL_REGEX)) {
        const sha = match[3].toLowerCase();

        addReference(references, {
            key: `github-commit:${sha}`,
            value: sha,
            method: "commit_sha",
            confidence: "high",
        });
    }

    // 6. Match SHA prefixes only against commits actually
    // present in this collection.
    for (const match of text.matchAll(SHA_REGEX)) {
        const token = match[0].toLowerCase();

        const candidates = knownCommitShas.filter(
            (sha) => sha.startsWith(token)
        );

        // Don't match ambiguous abbreviated SHAs.
        if (candidates.length !== 1) continue;

        const sha = candidates[0];

        addReference(references, {
            key: `github-commit:${sha}`,
            value: sha,
            method: "commit_sha",
            confidence: "high",
        });
    }

    // 7. Add the GitHub record's own identity as a
    // reference so other sources can link to it.
    if (
        record.source === "github" &&
        (record.kind === "pull_request" || record.kind === "issue")
    ) {
        const match = record.externalId.match(/^(.+)#(\d+)$/);

        if (match) {
            const repository = (
                record.scope.id || match[1]
            ).toLowerCase();

            const number = match[2];

            addReference(references, {
                key: `github-item:${repository}#${number}`,
                value: `${repository}#${number}`,
                method: "github_repo_reference",
                confidence: "high",
            });
        }
    }

    // 8. Add commit record's own SHA.
    if (
        record.source === "github" &&
        record.kind === "commit"
    ) {
        const sha = record.externalId.toLowerCase();

        if (/^[a-f0-9]{7,40}$/.test(sha)) {
            addReference(references, {
                key: `github-commit:${sha}`,
                value: sha,
                method: "commit_sha",
                confidence: "high",
            });
        }
    }

    return [...references.values()];
}
