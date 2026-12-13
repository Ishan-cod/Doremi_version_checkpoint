import { buildAnalysisUnits } from "#lib/analysis/build_analysis_units.js";
import { AnalysisOutputSchema } from "#lib/analysis/output_schema.js";
import type { AnalysisUnit } from "#lib/analysis/types.js";
import { buildCorrelationCandidates } from "#lib/correlation/candidate_generator.js";
import { correlateEvidence } from "#lib/correlation/correlate.js";
import { collectGitHubRepository } from "#subagents/data_collectors/lib/github/collect.js";
import { collectJiraProject } from "#subagents/data_collectors/lib/jira/issues/collect.js";
import { normalizeSlackCollection } from "#subagents/data_collectors/lib/normalization/slack/messages.js";
import { normalizeJiraCollection } from "#subagents/data_collectors/lib/normalization/tickets/issues.js";
import { EvidenceRecord } from "#subagents/data_collectors/lib/normalization/types.js";
import { collectSlackChannel } from "#subagents/data_collectors/lib/slack/messages/collect.js";
import {
    defineWorkflowTool,
    type WorkflowStepToolContext,
} from "eve/tools";



import { z } from "zod";
import {
    validateSemanticDecisions,
    validateAnalysisAssessments,
} from "#lib/analysis/validation.js";
import {
    selectApprovedAssessments,
    type ReleaseAudience,
} from "#lib/release_notes/select_approved_changes.js";
import { ReleaseNoteDraftSchema } from "#subagents/release_note_writer/output_schema.js";
import {
    checkCustomerDraftSafety,
    validateReleaseNoteDrafts,
    validateReleaseNoteWarnings,
} from "#lib/release_notes/validate_drafts.js";
import {
    buildReleasePackage,
} from "#lib/release_notes/build_release_package.js";
import { debugLog } from "#lib/debug.js";

function withTimeout(
    parentSignal: AbortSignal | undefined,
    ms: number
): AbortSignal {
    const timeoutSignal = AbortSignal.timeout(ms);
    return parentSignal
        ? AbortSignal.any([parentSignal, timeoutSignal])
        : timeoutSignal;
}

type SourceStatus = "success" | "partial" | "failed" | "skipped";

type SourceStepResult = {
    status: SourceStatus;
    records: EvidenceRecord[];
    warnings: string[];
};

function getWarnings(value: unknown): string[] {
    if (!value || typeof value !== "object") return [];

    const root = value as Record<string, unknown>;

    const directWarnings = root.warnings;

    if (Array.isArray(directWarnings)) {
        return directWarnings.filter(
            (item): item is string => typeof item === "string"
        );
    }

    const collection = root.collection;

    if (collection && typeof collection === "object") {
        const warnings = (collection as Record<string, unknown>).warnings;

        if (Array.isArray(warnings)) {
            return warnings.filter(
                (item): item is string => typeof item === "string"
            );
        }
    }

    return [];
}

function sourceSuccess(
    records: EvidenceRecord[],
    warnings: string[] = []
): SourceStepResult {
    return {
        status: warnings.length > 0 ? "partial" : "success",
        records,
        warnings,
    };
}

function sourceFailure(error: unknown): SourceStepResult {
    return {
        status: "failed",
        records: [],
        warnings: [
            error instanceof Error ? error.message : String(error),
        ],
    };
}

function skippedSource(): SourceStepResult {
    return {
        status: "skipped",
        records: [],
        warnings: [],
    };
}

const InputSchema = z.object({
    since: z.string().min(10),
    until: z.string().min(10),

    github: z
        .object({
            repository: z.string().min(1).optional(),
        })
        .nullish(),

    slack: z
        .object({
            channelName: z.string().min(1).optional(),
        })
        .nullish(),

    jira: z
        .object({
            projectKey: z.string().min(1).optional(),
        })
        .nullish(),
}).strict().refine(
    (input) => Boolean(
        input.github?.repository ||
        input.slack?.channelName ||
        input.jira?.projectKey
    ),
    {
        message: "At least one data source must be provided.",
    }
);

const ANALYSIS_BATCH_SIZE = Number(process.env.ANALYSIS_BATCH_SIZE) || 4;
const MAX_ANALYSIS_UNITS = Number(process.env.MAX_ANALYSIS_UNITS) || 20;
const MAX_ANALYSIS_PROMPT_CHARS = Number(process.env.MAX_ANALYSIS_PROMPT_CHARS) || 24_000;
const MAX_CORRELATION_CANDIDATES = Number(process.env.MAX_CORRELATION_CANDIDATES) || 20;

const HIGH_SIGNAL_EVIDENCE_TERMS = [
    "pro", "plan", "plan_limited", "beta", "beta_limited", "rollback",
    "roll back", "rolled back", "rolled-back", "revert", "reverted",
    "reverting", "flag", "moved", "menu", "action", "shipped", "live",
    "deployed", "breaking", "customer",
];
const HIGH_SIGNAL_EVIDENCE_PATTERN = /(?:^|[^a-z0-9])(?:pro|plan(?:[-_ ]limited)?|beta(?:[-_ ]limited)?|rollback|roll[-_ ]?back|revert(?:ed|ing)?|flag|moved|menu|action|shipped|live|deployed|breaking|customer)(?=$|[^a-z0-9])/i;

function evidenceTextPriority(value: unknown): number {
    const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
    return HIGH_SIGNAL_EVIDENCE_TERMS.reduce(
        (score, term) => {
            const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            return score + (new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(text) ? 1 : 0);
        },
        0
    );
}

function prioritizeHighSignalText(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    const parts = value.split(/(?<=\n)|(?<=[.!?])\s+/).filter(Boolean);
    const ranked = parts
        .map((part, index) => ({
            part,
            index,
            priority: evidenceTextPriority(part),
        }))
        .sort((a, b) => b.priority - a.priority || a.index - b.index);
    let result = "";
    for (const { part } of ranked) {
        const separator = result ? " " : "";
        const remaining = maxLength - result.length - separator.length;
        if (remaining <= 0) break;
        let candidate = part;
        if (candidate.length > remaining) {
            if (!HIGH_SIGNAL_EVIDENCE_PATTERN.test(candidate)) continue;
            const signalIndex = candidate.search(HIGH_SIGNAL_EVIDENCE_PATTERN);
            const context = Math.min(120, Math.floor(remaining / 4));
            const start = Math.max(0, signalIndex - context);
            candidate = candidate.slice(start, start + remaining);
        }
        result += separator + candidate;
    }
    if (result.length > 0) return result;
    return value.slice(0, maxLength);
}

function compactPromptContent(
    value: unknown,
    budget: { remaining: number }
): unknown {
    if (typeof value === "string") {
        const compact = prioritizeHighSignalText(value, budget.remaining);
        budget.remaining -= compact.length;
        return compact;
    }
    if (Array.isArray(value)) {
        return [...value]
            .sort((a, b) => evidenceTextPriority(b) - evidenceTextPriority(a))
            .slice(0, 4)
            .map((item) => compactPromptContent(item, budget));
    }
    if (!value || typeof value !== "object") return value;

    const usefulKeys = new Set([
        "text", "body", "summary", "status", "state", "labels",
        "deploymentStatus", "customerAvailability", "rollbackStatus",
        "customerFacing", "isMerged", "messageType", "subtype",
        "comments", "discussionComments", "reviews", "changelog",
        "items", "changes", "files", "fixVersions", "isThreadReply",
        "releaseEvidence", "tagName", "publishedAt", "prerelease",
    ]);
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([key]) => usefulKeys.has(key))
            .slice(0, 12)
            .map(([key, item]) => [key, compactPromptContent(item, budget)])
    );
}

function buildAnalysisMessage(
    units: AnalysisUnit[],
    compact = false
): string {
    const chooseEvidence = (unit: AnalysisUnit) => {
        const ranked = unit.evidence
            .map((record, index) => ({
                record,
                index,
                score:
                    evidenceTextPriority({
                        title: record.title,
                        description: record.description,
                        labels: record.labels,
                        content: record.content,
                    }) * 20 +
                    (record.kind === "release" ? 1_000 :
                        record.kind === "ticket" ? 20 :
                            record.kind === "pull_request" ? 15 :
                                record.kind === "message" ? 12 : 0),
            }))
            .sort((a, b) => b.score - a.score || a.index - b.index);
        const selected = new Map<string, typeof ranked[number]>();
        for (const item of ranked) {
            if (!selected.has(item.record.source)) {
                selected.set(item.record.source, item);
            }
        }
        const result = [...selected.values()]
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, 8);
        for (const item of ranked) {
            if (result.length >= 8) break;
            if (!result.some((selectedItem) => selectedItem.record.id === item.record.id)) {
                result.push(item);
            }
        }
        return result.map((item) => item.record);
    };

    return [
        "Analyze the following product-change evidence units.",
        "",
        "Return one assessment for every supplied unit.",
        "Use only the supplied evidence.",
        "Do not generate release notes.",
        "",
        JSON.stringify({
            units: units.map((unit) => ({
                ...unit,
                recordIds: chooseEvidence(unit).map((record) => record.id),
                evidence: chooseEvidence(unit).map((record) => {
                    const descriptionBudget = { remaining: compact ? 500 : 1_200 };
                    const description = record.description
                        ? compactPromptContent(record.description, descriptionBudget)
                        : null;
                    return {
                        id: record.id,
                        source: record.source,
                        kind: record.kind,
                        ...(!compact && {
                            scope: record.scope,
                            externalId: record.externalId,
                        }),
                        title: prioritizeHighSignalText(record.title, compact ? 120 : 180),
                        description,
                        providerStatus: record.providerStatus,
                        ...(!compact && {
                            labels: record.labels.slice(0, 6),
                            timestamps: record.timestamps,
                        }),
                        lifecycle: record.lifecycle,
                        content: compactPromptContent(
                            record.content,
                            { remaining: compact ? 320 : 600 }
                        ),
                    };
                }),
                relationships: compact
                    ? unit.relationships.slice(0, 3).map((item) => ({
                        fromRecordId: item.fromRecordId,
                        toRecordId: item.toRecordId,
                        type: item.type,
                        confidence: item.confidence,
                    }))
                    : unit.relationships.slice(0, 6).map((item) => ({
                        ...item,
                        rationale: item.rationale?.slice(0, 200),
                        reference: item.reference?.slice(0, 120) ?? null,
                    })),
            })),
        }),
    ].join("\n");
}

async function collectGithubStep(
    repository: string,
    since: string,
    until: string
): Promise<SourceStepResult> {
    "use step";
    debugLog("collectGithubStep:start", { repository, since, until });

    try {
        const result = await collectGitHubRepository({
            repository,
            since,
            until,
        });

        const stepResult = sourceSuccess(
            result.records,
            getWarnings(result)
        );
        debugLog("collectGithubStep:finish", stepResult);
        return stepResult;
    } catch (error) {
        debugLog("collectGithubStep:error", error);
        return sourceFailure(error);
    }
}


async function collectSlackStep(
    channelName: string,
    since: string,
    until: string
): Promise<SourceStepResult> {
    "use step";
    debugLog("collectSlackStep:start", { channelName, since, until });

    try {
        const raw = await collectSlackChannel({
            channelName,
            since,
            until,
        });

        const normalized = normalizeSlackCollection(raw);

        const stepResult = sourceSuccess(
            normalized,
            getWarnings(raw)
        );
        debugLog("collectSlackStep:finish", stepResult);
        return stepResult;
    } catch (error) {
        debugLog("collectSlackStep:error", error);
        return sourceFailure(error);
    }
}

async function collectJiraStep(
    projectKey: string,
    since: string,
    until: string
): Promise<SourceStepResult> {
    "use step";
    debugLog("collectJiraStep:start", { projectKey, since, until });

    try {
        const raw = await collectJiraProject({
            projectKey,
            since,
            until,
        });

        const normalized = normalizeJiraCollection(raw);

        const stepResult = sourceSuccess(
            normalized,
            getWarnings(raw)
        );
        debugLog("collectJiraStep:finish", stepResult);
        return stepResult;
    } catch (error) {
        debugLog("collectJiraStep:error", error);
        return sourceFailure(error);
    }
}

const SemanticDecisionSchema = z.object({
    candidateId: z.string(),

    recordAId: z.string(),
    recordBId: z.string(),

    decision: z.enum([
        "related",
        "not_related",
        "uncertain",
    ]),

    confidence: z.enum([
        "low",
        "medium",
    ]),

    rationale: z.string(),

    evidence: z.object({
        recordAQuote: z.string(),
        recordBQuote: z.string(),
    }).nullable(),
});

const SemanticOutputSchema = z.object({
    decisions: z.array(SemanticDecisionSchema),
});


async function getGeneratedAtStep(): Promise<string> {
    "use step";

    return new Date().toISOString();
}

async function saveReleasePackageFiles(
    ctx: WorkflowStepToolContext,
    input: {
        callId: string;
        audience: ReleaseAudience;
        markdown: string;
        json: string;
    }
) {
    "use step";

    const sandbox = await ctx.getSandbox();

    // Create a safe, repeatable filename.
    const safeCallId = input.callId.replace(
        /[^a-zA-Z0-9_-]/g,
        "_"
    );

    const filename =
        `release-notes-${input.audience}-${safeCallId}`;

    const markdownPath =
        `/workspace/${filename}.md`;

    const jsonPath =
        `/workspace/${filename}.json`;

    // Whole-file writes are safe to repeat on workflow retries.
    await sandbox.writeTextFile({
        path: markdownPath,
        content: input.markdown,
    });

    await sandbox.writeTextFile({
        path: jsonPath,
        content: input.json,
    });

    return {
        markdownPath,
        jsonPath,
        status: "saved" as const,
    };
}


export default defineWorkflowTool({
    description:
        "Collect release evidence from GitHub, Slack and Jira, correlate it, and analyze customer-facing product changes.",

    inputSchema: InputSchema,



    async execute(input, ctx) {
        "use workflow";
        debugLog("run_release_analysis.execute:start", input);

        const [github, slack, jira] = await Promise.all([
            input.github?.repository
                ? collectGithubStep(
                    input.github.repository,
                    input.since,
                    input.until
                )
                : Promise.resolve(skippedSource()),

            input.slack?.channelName
                ? collectSlackStep(
                    input.slack.channelName,
                    input.since,
                    input.until
                )
                : Promise.resolve(skippedSource()),

            input.jira?.projectKey
                ? collectJiraStep(
                    input.jira.projectKey,
                    input.since,
                    input.until
                )
                : Promise.resolve(skippedSource()),
        ]);

        debugLog("run_release_analysis.collected", {
            github: github.records.length,
            slack: slack.records.length,
            jira: jira.records.length,
        });

        const records = [
            ...github.records,
            ...slack.records,
            ...jira.records,
        ];
        debugLog("run_release_analysis.collected_records", {
            count: records.length,
            bySource: {
                github: github.records.length,
                slack: slack.records.length,
                jira: jira.records.length,
            },
            statuses: { github: github.status, slack: slack.status, jira: jira.status },
            warnings: { github: github.warnings, slack: slack.warnings, jira: jira.warnings },
            records,
        });

        if (records.length === 0) {
            return {
                status: "no_assessments",
                message: "No records found in the specified date range.",
                unassessedUnitIds: [],
            };
        }

        // 1. Deterministic correlation
        const deterministic = correlateEvidence(records);
        debugLog("correlateEvidence.output", deterministic);

        // 2. Generate semantic matching candidates
        const candidates = buildCorrelationCandidates(
            records,
            deterministic,
            MAX_CORRELATION_CANDIDATES,
            3
        );
        debugLog("buildCorrelationCandidates.output", candidates);

        const conciseCandidates = candidates.map((candidate) => {
            const compactRecord = (record: typeof candidate.left) => ({
                ...record,
                title: record.title.slice(0, 120),
                description: [record.description, record.context]
                    .filter(Boolean)
                    .join(" ")
                    .slice(0, 300),
                context: "",
            });

            return {
                ...candidate,
                sharedTerms: candidate.sharedTerms.slice(0, 8),
                left: compactRecord(candidate.left),
                right: compactRecord(candidate.right),
            };
        });

        let semanticDecisions: z.infer<
            typeof SemanticOutputSchema
        >["decisions"] = [];

        let semanticWarnings: string[] = [];

        if (candidates.length > 0) {
            try {
                const response = await ctx
                    .agent("evidence_correlator")
                    .send(
                        JSON.stringify({
                            task: "Evaluate the candidate evidence pairs.",

                            instructions: [
                                "Evaluate every candidate independently.",
                                "Return related, not_related, or uncertain.",
                                "Never assign high confidence.",
                                "For related decisions, provide exact quotes from both records.",
                                "Return the exact candidateId and recordAId and recordBId.",
                                "Do not invent evidence.",
                            ],

                            candidates: conciseCandidates,
                        }),
                        {
                            outputSchema: SemanticOutputSchema,
                            signal: withTimeout(
                                ctx.abortSignal,
                                180_000
                            ),
                        }
                    );

                const result = await response.result();

                if (!result.data) {
                    throw new Error(
                        "Evidence correlator returned no structured data."
                    );
                }

                semanticDecisions = result.data.decisions;
                debugLog("evidence_correlator.output", result);
            } catch (error) {
                debugLog("evidence_correlator.error", error);
                semanticWarnings.push(
                    error instanceof Error
                        ? error.message
                        : String(error)
                );
            }
        }

        semanticDecisions = validateSemanticDecisions(
            records,
            semanticDecisions
        );
        debugLog("validateSemanticDecisions.output", semanticDecisions);

        const semanticDecisionsForBuilder = semanticDecisions.map(
            (decision) => ({
                ...decision,
                recordIds: [
                    decision.recordAId,
                    decision.recordBId,
                ] as [string, string],
            })
        );

        // Build analysis units.
        const analysisResult = buildAnalysisUnits({
            records,
            deterministicGroups: deterministic.groups,
            semanticDecisions: semanticDecisionsForBuilder,
            maxUnits: MAX_ANALYSIS_UNITS,
        });

        const analysisUnits = analysisResult.units;

        if (analysisUnits.length === 0) {
            return {
                status: "no_assessments",
                message: "No product changes are available for review.",
                unassessedUnitIds: [],
            };
        }

        debugLog("buildAnalysisUnits.output", analysisResult);

        // Invoke analysis sequentially in small batches for local Ollama.
        const initialBatches: AnalysisUnit[][] = [];
        for (let index = 0; index < analysisUnits.length; index += ANALYSIS_BATCH_SIZE) {
            const batch = analysisUnits.slice(index, index + ANALYSIS_BATCH_SIZE);
            if (
                batch.length > 1 &&
                buildAnalysisMessage(batch).length > MAX_ANALYSIS_PROMPT_CHARS
            ) {
                initialBatches.push([batch[0]], [batch[1]]);
            } else {
                initialBatches.push(batch);
            }
        }
        const batchCount = initialBatches.length;
        const assessments: z.infer<
            typeof AnalysisOutputSchema
        >["assessments"] = [];

        for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
            const batchUnits = initialBatches[batchIndex];
            let analysisMessage = buildAnalysisMessage(batchUnits);
            if (analysisMessage.length > MAX_ANALYSIS_PROMPT_CHARS) {
                analysisMessage = buildAnalysisMessage(batchUnits, true);
            }

            let parsedBatch: z.infer<typeof AnalysisOutputSchema> | undefined;
            for (let attempt = 0; attempt < 2; attempt += 1) {
                // ctx.agent() opens a new session on each call, so retries and
                // later batches never inherit a previous batch's conversation.
                const response = await ctx
                    .agent("analysis_agent")
                    .send(analysisMessage, {
                        outputSchema: AnalysisOutputSchema,
                        signal: withTimeout(ctx.abortSignal, 180_000),
                    });
                const childResult = await response.result();

                if (!childResult.data) {
                    debugLog("analysis_agent.missing_data", {
                        status: childResult.status,
                        error: childResult.error,
                        reply: childResult.reply?.slice(0, 1000),
                        unitCount: batchUnits.length,
                        promptChars: analysisMessage.length,
                        batchIndex: batchIndex + 1,
                        batchCount,
                        attempt: attempt + 1,
                    });

                    if (
                        attempt === 0 &&
                        childResult.status === "cancelled"
                    ) {
                        debugLog("analysis_agent.retrying_batch", {
                            batchIndex: batchIndex + 1,
                            batchCount,
                            status: childResult.status,
                        });
                        continue;
                    }

                    if (childResult.status === "failed") {
                        throw new Error(
                            `Analysis Agent failed: ${childResult.error?.message ?? "Unknown error"
                            }`
                        );
                    }

                    throw new Error(
                        `Analysis Agent returned no structured data (status=${childResult.status}, promptChars=${analysisMessage.length}, batch=${batchIndex + 1}/${batchCount}).`
                    );
                }

                if (childResult.status === "failed") {
                    throw new Error(
                        `Analysis Agent failed: ${childResult.error?.message ?? "Unknown error"
                        }`
                    );
                }

                parsedBatch = AnalysisOutputSchema.parse(childResult.data);
                break;
            }

            if (!parsedBatch) {
                throw new Error(
                    `Analysis Agent returned no structured data for batch ${batchIndex + 1}/${batchCount}.`
                );
            }

            assessments.push(...parsedBatch.assessments);
            debugLog("analysis_agent.output", {
                batchIndex: batchIndex + 1,
                batchCount,
                result: parsedBatch,
            });
        }

        const validation = validateAnalysisAssessments(
            analysisUnits,
            assessments
        );
        debugLog("validateAnalysisAssessments.output", validation);

        const validatedAssessments = validation.assessments;

        const unassessedUnitIds = validation.unassessedUnitIds;

        // ==========================================
        // HUMAN APPROVAL 1: Choose audience
        // ==========================================

        if (validatedAssessments.length === 0) {
            return {
                status: "no_assessments",
                message: "No product changes are available for review.",
                unassessedUnitIds,
            };
        }

        const audienceAnswer = await ctx.ask(
            {
                title: "Choose release-note audience",

                prompt:
                    "Who are these release notes intended for?",

                display: "select",

                options: [
                    {
                        id: "customer",
                        label: "Customer release notes",
                        description:
                            "For externally published product updates.",
                    },
                    {
                        id: "internal",
                        label: "Internal briefing",
                        description:
                            "For internal product and engineering updates.",
                    },
                    {
                        id: "both",
                        label: "Internal briefing + Customer release notes",
                        description:
                            "Prepare the internal briefing first, then customer notes, from one analysis run.",
                        style: "primary",
                    },
                ],
            },
            {
                signal: ctx.abortSignal,
            }
        );

        if (
            audienceAnswer.status !== "answered" ||
            !audienceAnswer.optionId
        ) {
            return {
                status: "approval_not_received",
                reason: audienceAnswer.status,
                message: "No release-note audience was approved.",
            };
        }

        if (
            audienceAnswer.optionId !== "customer" &&
            audienceAnswer.optionId !== "internal" &&
            audienceAnswer.optionId !== "both"
        ) {
            throw new Error("Invalid audience selection.");
        }

        const audienceChoice = audienceAnswer.optionId;
        const selectedAudiences: ReleaseAudience[] = audienceChoice === "both"
            ? ["internal", "customer"]
            : [audienceChoice];

        const commonResultFields = {
            dateRange: {
                since: input.since,
                until: input.until,
            },
            totalRecords: records.length,
            sources: {
                github: {
                    status: github.status,
                    recordCount: github.records.length,
                    warnings: github.warnings,
                },
                slack: {
                    status: slack.status,
                    recordCount: slack.records.length,
                    warnings: slack.warnings,
                },
                jira: {
                    status: jira.status,
                    recordCount: jira.records.length,
                    warnings: jira.warnings,
                },
            },
            correlation: {
                deterministicGroups: deterministic.groups.length,
                unmatchedRecords: deterministic.unmatchedRecordIds.length,
                candidatePairs: candidates.length,
                groups: deterministic.groups.map((group) => ({
                    id: group.id,
                    recordCount: group.recordIds.length,
                    sources: group.sources,
                    confidence: group.confidence,
                })),
                semanticRelated: semanticDecisions.filter(
                    (item) => item.decision === "related"
                ).length,
                semanticUncertain: semanticDecisions.filter(
                    (item) => item.decision === "uncertain"
                ).length,
                semanticNotRelated: semanticDecisions.filter(
                    (item) => item.decision === "not_related"
                ).length,
                semanticWarnings,
            },
            analysis: {
                unitsCreated: analysisUnits.length,
                totalUnits: analysisResult.totalUnits,
                omittedUnits: analysisResult.omittedUnits,
                omittedUnitIds: analysisResult.omittedUnitIds,
                unitIds: analysisUnits.map((unit) => unit.id),
                assessments: validatedAssessments,
                unassessedUnitIds,
            },
        };

        type AudienceFlowResult = {
            status: string;
            releasePackage?: unknown;
            exportFiles?: unknown;
            [key: string]: unknown;
        };



        // ==========================================
        // HUMAN APPROVAL 2: Select product changes
        // ==========================================

        const runAudienceFlow = async (
            audience: ReleaseAudience
        ): Promise<AudienceFlowResult> => {

        const assessmentSummary = validatedAssessments
            .map((assessment, index) => [
                `[${index + 1}] ${assessment.changeTitle}`,
                `Unit ID: ${assessment.unitId}`,
                `Recommendation: ${assessment.recommendation}`,
                `Release status: ${assessment.releaseStatus}`,
                `Availability: ${assessment.availability}`,
                `Confidence: ${assessment.confidence}`,
                `Customer action: ${assessment.customerAction}`,
                `Summary: ${assessment.summary}`,
                `Contradictions: ${assessment.contradictions.length > 0 ? assessment.contradictions.join("; ") : "None stated."}`,
                `Missing info: ${assessment.missingInformation.length > 0 ? assessment.missingInformation.join("; ") : "None stated."}`,
            ].join("\n"))
            .join("\n\n--------------------\n\n");

        const approvalAnswer = await ctx.ask(
            {
                title: "Approve product changes",

                display: "text",

                allowFreeform: true,

                prompt: [
                    `Audience: ${audience}`,
                    "",
                    "Review the following assessments:",
                    "",
                    assessmentSummary,
                    "",
                    "Approve items by number (for example: 1, 2) or exact Unit ID.",
                    `You can also enter 'recommended' for items recommended for ${audience}, 'all' to approve every item, or 'none' to approve no changes.`,
                    ...(audience === "customer"
                        ? [
                            "To record PM confirmation of a live release, use 1:live (release only), 1:live:all_users, or 1:live:plan_limited. A live token also approves that item; availability must be explicit when the assessment says unknown. Use only after verifying the current customer release. These confirmations cannot override reverted, rolled-back, internal-only, beta-limited, or excluded changes.",
                        ]
                        : []),
                    "",
                    "Only approve changes you have reviewed.",
                ].join("\n"),
            },
            {
                signal: ctx.abortSignal,
            }
        );

        if (
            approvalAnswer.status !== "answered" ||
            !approvalAnswer.text
        ) {
            return {
                status: "approval_not_received",
                reason: approvalAnswer.status,
                audience,
                message: "No product changes were approved.",
            };
        }

        // Resolve numbers, exact IDs, and explicit selection keywords.
        const knownUnitIds = new Set(validatedAssessments.map((item) => item.unitId));
        const approvedSet = new Set<string>();
        const approvalTokens = approvalAnswer.text
            .trim()
            .split(/[\s,]+/)
            .filter(Boolean);
        const unknownApprovedIds: string[] = [];
        const humanConfirmations = new Map<string, {
            humanConfirmedRelease: true;
            humanConfirmedAvailability?: "all_users" | "plan_limited";
        }>();
        const audienceRecommendation = audience === "customer"
            ? "customer_notes"
            : "internal_briefing";

        if (approvalTokens.length === 1 && approvalTokens[0].toLowerCase() === "none") {
            // An explicit none leaves the selection empty.
        } else {
            for (const token of approvalTokens) {
                const normalizedToken = token.toLowerCase();
                if (normalizedToken === "all") {
                    validatedAssessments.forEach((item) => approvedSet.add(item.unitId));
                } else if (normalizedToken === "recommended") {
                    validatedAssessments
                        .filter((item) => item.recommendation === audienceRecommendation)
                        .forEach((item) => approvedSet.add(item.unitId));
                } else if (audience === "customer") {
                    const confirmationMatch = token.match(
                        /^(.+):live(?::(all_users|plan_limited))?$/i
                    );
                    if (confirmationMatch) {
                        const [, reference, availability] = confirmationMatch;
                        const assessment = /^\d+$/.test(reference)
                            ? validatedAssessments[Number(reference) - 1]
                            : validatedAssessments.find((item) => item.unitId === reference);
                        if (!assessment) {
                            unknownApprovedIds.push(token);
                        } else {
                            approvedSet.add(assessment.unitId);
                            humanConfirmations.set(assessment.unitId, {
                                humanConfirmedRelease: true,
                                ...(availability
                                    ? { humanConfirmedAvailability: availability.toLowerCase() as "all_users" | "plan_limited" }
                                    : {}),
                            });
                        }
                    } else if (/^\d+$/.test(token)) {
                        const assessment = validatedAssessments[Number(token) - 1];
                        if (assessment) approvedSet.add(assessment.unitId);
                        else unknownApprovedIds.push(token);
                    } else if (validatedAssessments.some((item) => item.unitId === token)) {
                        approvedSet.add(token);
                    } else {
                        unknownApprovedIds.push(token);
                    }
                } else if (/^\d+$/.test(token)) {
                    const assessment = validatedAssessments[Number(token) - 1];
                    if (assessment) approvedSet.add(assessment.unitId);
                    else unknownApprovedIds.push(token);
                } else if (knownUnitIds.has(token)) {
                    approvedSet.add(token);
                } else {
                    unknownApprovedIds.push(token);
                }
            }
        }

        const approvedUnitIds = [...approvedSet];

        if (unknownApprovedIds.length > 0) {
            return {
                status: "invalid_approval_response",
                unknownIds: unknownApprovedIds,
                message:
                    "Some approved IDs did not match the displayed assessments. No drafts were generated.",
            };
        }




        // ==========================================
        // DETERMINISTIC PUBLICATION ELIGIBILITY
        // ==========================================

        const audienceAssessments = validatedAssessments.map((assessment) => ({
            ...assessment,
            ...(humanConfirmations.get(assessment.unitId) ?? {}),
        }));

        const selection = selectApprovedAssessments({
            assessments: audienceAssessments,
            approvedUnitIds,
            audience,
        });

        // An explicit approval does not override eligibility.
        if (selection.selected.length === 0) {
            return {
                status: "no_eligible_approved_changes",

                audience,

                approvedUnitIds,

                humanConfirmations: Object.fromEntries(humanConfirmations),

                excluded: selection.excluded,

                notApprovedUnitIds:
                    selection.notApprovedUnitIds,

                message: approvedUnitIds.length === 0
                    ? "No product changes were approved."
                    : "No approved assessments passed publication eligibility checks.",
            };
        }

        const selectedForWriting = selection.selected.map((assessment) => ({
            ...assessment,
            humanConfirmedRelease: assessment.humanConfirmedRelease ?? false,
            humanConfirmedAvailability: assessment.humanConfirmedAvailability,
        }));

        // ==========================================
        // RELEASE NOTE GENERATION
        // ==========================================

        const writerMessage = [
            `Audience: ${audience}.`,
            "",
            "Write one release note draft for every supplied assessment.",
            "Use only the supplied approved assessments.",
            "Do not invent facts or change availability.",
            "Keep each draft concise and understandable.",
            "Return the exact unit ID and supporting evidence record IDs.",
            "",
            JSON.stringify({
                audience,
                assessments: selectedForWriting,
            }),
        ].join("\n");

        // Invoke the dedicated writing specialist.
        const writerResponse = await ctx
            .agent("release_note_writer")
            .send(writerMessage, {
                outputSchema: ReleaseNoteDraftSchema,
                signal: withTimeout(
                    ctx.abortSignal,
                    240_000
                ),
            });

        const writerResult = await writerResponse.result();

        if (writerResult.status === "failed") {
            throw new Error(
                `Release Note Writer failed: ${writerResult.error?.message ?? "Unknown error"
                }`
            );
        }

        if (!writerResult.data) {
            throw new Error(
                "Release Note Writer returned no structured data."
            );
        }

        // Validate the model output against the schema.
        const parsedDrafts = ReleaseNoteDraftSchema.parse(
            writerResult.data
        );

        // Validate that all drafts correspond to approved assessments.
        const truncationWarnings: string[] = [];
        const validatedDrafts = validateReleaseNoteDrafts(
            selectedForWriting,
            parsedDrafts.drafts,
            audience,
            truncationWarnings
        );

        const selectedAssessmentMap = new Map(
            selectedForWriting.map((assessment) => [
                assessment.unitId,
                assessment,
            ])
        );

        // Reusable for the first draft and any revised draft.
        const makeFinalDrafts = (
            drafts: typeof validatedDrafts
        ) => {
            return drafts.map((draft) => {
                const assessment = selectedAssessmentMap.get(
                    draft.unitId
                );

                if (!assessment) {
                    throw new Error(
                        `Missing approved assessment: ${draft.unitId}`
                    );
                }

                return {
                    ...draft,

                    metadata: {
                        customerImpact: assessment.customerImpact,
                        implementationStatus:
                            assessment.implementationStatus,
                        releaseStatus: assessment.releaseStatus,
                        availability: assessment.availability,
                        humanConfirmedRelease: assessment.humanConfirmedRelease ?? false,
                        humanConfirmedAvailability: assessment.humanConfirmedAvailability ?? null,
                        customerAction: assessment.customerAction,
                        confidence: assessment.confidence,
                    },
                };
            });
        };

        let finalDrafts = makeFinalDrafts(validatedDrafts);

        let writerWarnings = validateReleaseNoteWarnings(
            parsedDrafts.warnings
        );
        writerWarnings = [
            ...writerWarnings,
            ...validateReleaseNoteWarnings(truncationWarnings),
        ];
        if (audience === "customer") {
            writerWarnings = [
                ...writerWarnings,
                ...checkCustomerDraftSafety(selectedForWriting, validatedDrafts),
            ];
        }

        let finalStatus:
            | "approved_for_handoff"
            | "drafts_rejected"
            | "review_not_completed" = "review_not_completed";

        let finalReviewDecision = "pending";

        let revisionCount = 0;


        const buildReviewPrompt = (
            drafts: typeof finalDrafts,
            warnings: string[],
        ) => {
            const summary = drafts.map((draft, index) => {
                return [
                    `${index + 1}. ${draft.title}`,
                    "",
                    draft.body,
                    "",
                    `Availability: ${draft.metadata.availability === "unknown" && draft.metadata.humanConfirmedAvailability
                        ? `${draft.metadata.humanConfirmedAvailability} (PM confirmed)`
                        : draft.metadata.availability}`,
                    `Release status: ${draft.metadata.releaseStatus}${draft.metadata.humanConfirmedRelease ? " (PM confirmed live)" : ""}`,
                    `Customer action: ${draft.metadata.customerAction}`,
                    `Evidence: ${draft.evidenceRecordIds.join(", ")}`,
                ].join("\n");
            }).join("\n\n------------------------------\n\n");

            return [
                `Audience: ${audience}`,
                ...(warnings.length > 0
                    ? [
                        "",
                        "Warnings to review:",
                        ...warnings.map((warning) => `- ${warning}`),
                    ]
                    : []),
                "",
                "Review the following generated release notes:",
                "",
                summary,
                "",
                "Choose whether to approve, request a revision, or reject.",
                "Approval means ready for handoff, not automatic publication.",
            ].join("\n");
        };




        // ==========================================
        // FINAL HUMAN REVIEW
        // ==========================================

        const reviewAnswer = await ctx.ask(
            {
                title: "Final release-note review",

                prompt: buildReviewPrompt(finalDrafts, writerWarnings),

                display: "select",

                options: [
                    {
                        id: "approve",
                        label: "Approve drafts for handoff",
                        description:
                            "The drafts are ready for the next publication process.",
                        style: "primary",
                    },
                    {
                        id: "revise",
                        label: "Request changes",
                        description:
                            "Send editorial feedback to the writer.",
                    },
                    {
                        id: "reject",
                        label: "Reject drafts",
                        description:
                            "Do not proceed with these drafts.",
                        style: "danger",
                    },
                ],
            },
            {
                signal: ctx.abortSignal,
            }
        );

        if (reviewAnswer.status === "answered") {
            if (reviewAnswer.optionId === "approve") {
                finalStatus = "approved_for_handoff";
                finalReviewDecision = "approved";
            }

            else if (reviewAnswer.optionId === "reject") {
                finalStatus = "drafts_rejected";
                finalReviewDecision = "rejected";
            }

            else if (reviewAnswer.optionId === "revise") {
                finalReviewDecision = "revision_requested";

                // Revision implementation goes here.

                // ==========================================
                // REQUEST EDITORIAL FEEDBACK
                // ==========================================

                const feedbackAnswer = await ctx.ask(
                    {
                        title: "Describe requested changes",

                        prompt: [
                            "Describe exactly what should be changed.",
                            "",
                            "Examples:",
                            "- Make the language simpler.",
                            "- Shorten the descriptions.",
                            "- Remove unnecessary technical terminology.",
                            "- Make the customer impact clearer.",
                            "",
                            "The writer cannot change verified facts or availability.",
                        ].join("\n"),

                        display: "text",
                        allowFreeform: true,
                    },
                    {
                        signal: ctx.abortSignal,
                    }
                );

                if (
                    feedbackAnswer.status === "answered" &&
                    feedbackAnswer.text?.trim()
                ) {
                    const revisionMessage = [
                        `Audience: ${audience}`,
                        "",
                        "Revise the existing release-note drafts using the human feedback.",
                        "Preserve all factual information.",
                        "Do not change unit IDs or evidence record IDs.",
                        "Only improve the title and body.",
                        "",
                        "Approved assessments:",
                        JSON.stringify(selectedForWriting),
                        "",
                        "Current drafts:",
                        JSON.stringify(finalDrafts),
                        "",
                        "Human feedback:",
                        feedbackAnswer.text,
                    ].join("\n");

                    const revisionResponse = await ctx
                        .agent("release_note_writer")
                        .send(revisionMessage, {
                            outputSchema: ReleaseNoteDraftSchema,
                            signal: withTimeout(
                                ctx.abortSignal,
                                240_000
                            ),
                        });

                    const revisionResult = await revisionResponse.result();

                    if (revisionResult.status === "failed") {
                        throw new Error(
                            `Release note revision failed: ${revisionResult.error?.message ?? "Unknown error"
                            }`
                        );
                    }

                    if (!revisionResult.data) {
                        throw new Error(
                            "Writer returned no revised drafts."
                        );
                    }

                    const revisedParsed = ReleaseNoteDraftSchema.parse(
                        revisionResult.data
                    );

                    const revisedTruncationWarnings: string[] = [];
                    const revisedValidated = validateReleaseNoteDrafts(
                        selectedForWriting,
                        revisedParsed.drafts,
                        audience,
                        revisedTruncationWarnings
                    );

                    // Reattach trusted metadata.
                    finalDrafts = makeFinalDrafts(revisedValidated);

                    writerWarnings = [
                        ...validateReleaseNoteWarnings(revisedParsed.warnings),
                        ...validateReleaseNoteWarnings(revisedTruncationWarnings),
                        ...(audience === "customer"
                            ? checkCustomerDraftSafety(selectedForWriting, revisedValidated)
                            : []),
                    ];

                    revisionCount = 1;

                    // ==========================================
                    // REVIEW REVISED DRAFTS
                    // ==========================================

                    const revisedReview = await ctx.ask(
                        {
                            title: "Approve revised release notes",

                            prompt: [
                                "The writer has revised the drafts.",
                                "",
                                buildReviewPrompt(finalDrafts, writerWarnings),
                                "",
                                "This is the final review. Approve or reject.",
                            ].join("\n"),

                            display: "select",

                            options: [
                                {
                                    id: "approve",
                                    label: "Approve revised drafts",
                                    style: "primary",
                                },
                                {
                                    id: "reject",
                                    label: "Reject revised drafts",
                                    style: "danger",
                                },
                            ],
                        },
                        {
                            signal: ctx.abortSignal,
                        }
                    );

                    if (revisedReview.status === "answered") {
                        if (revisedReview.optionId === "approve") {
                            finalStatus = "approved_for_handoff";
                            finalReviewDecision = "approved_after_revision";
                        } else if (revisedReview.optionId === "reject") {
                            finalStatus = "drafts_rejected";
                            finalReviewDecision = "rejected_after_revision";
                        }
                    }
                }



            }
        }




        // ==========================================
        // BUILD RELEASE PACKAGE
        // ==========================================

        const generatedAt = await getGeneratedAtStep();
        const releasePackage =
            finalStatus === "approved_for_handoff" &&
                (
                    finalReviewDecision === "approved" ||
                    finalReviewDecision === "approved_after_revision"
                )
                ? buildReleasePackage({
                    audience,
                    since: input.since,
                    until: input.until,

                    drafts: finalDrafts,

                    approvedForHandoff: true,

                    finalReviewDecision,

                    revisionCount,

                    generatedAt: generatedAt,
                })
                : null;





        // ==========================================
        // EXPORT RELEASE PACKAGE FILES
        // ==========================================

        let exportFiles = null;
        if (releasePackage) {
            try {
                exportFiles = await saveReleasePackageFiles(ctx, {
                    callId: ctx.callId,
                    audience,
                    markdown: releasePackage.markdown,
                    json: releasePackage.json,
                });
            } catch (error) {
                const reason = error instanceof Error
                    ? error.message
                    : String(error);
                debugLog("run_release_analysis.export_skipped", { reason });
                exportFiles = {
                    status: "skipped" as const,
                    reason,
                    markdown: releasePackage.markdown,
                    json: releasePackage.json,
                };
            }
        }












        return {
            status: finalStatus,

            dateRange: {
                since: input.since,
                until: input.until,
            },

            approval: {
                audience,
                approvedUnitIds,
                humanConfirmations: Object.fromEntries(humanConfirmations),
            },

            selection: {
                selectedCount: selection.selected.length,

                selected: selection.selected.map(
                    (assessment) => ({
                        unitId: assessment.unitId,
                        title: assessment.changeTitle,
                        humanConfirmedRelease: assessment.humanConfirmedRelease ?? false,
                        humanConfirmedAvailability:
                            assessment.humanConfirmedAvailability ?? null,
                    })
                ),

                excluded: selection.excluded,

                notApprovedUnitIds:
                    selection.notApprovedUnitIds,
            },

            totalRecords: records.length,

            sources: {
                github: {
                    status: github.status,
                    recordCount: github.records.length,
                    warnings: github.warnings,
                },
                slack: {
                    status: slack.status,
                    recordCount: slack.records.length,
                    warnings: slack.warnings,
                },
                jira: {
                    status: jira.status,
                    recordCount: jira.records.length,
                    warnings: jira.warnings,
                },
            },

            correlation: {
                deterministicGroups: deterministic.groups.length,
                unmatchedRecords: deterministic.unmatchedRecordIds.length,
                candidatePairs: candidates.length,

                groups: deterministic.groups.map((group) => ({
                    id: group.id,
                    recordCount: group.recordIds.length,
                    sources: group.sources,
                    confidence: group.confidence,
                })),

                semanticRelated: semanticDecisions.filter(
                    (item) => item.decision === "related"
                ).length,

                semanticUncertain: semanticDecisions.filter(
                    (item) => item.decision === "uncertain"
                ).length,

                semanticNotRelated: semanticDecisions.filter(
                    (item) => item.decision === "not_related"
                ).length,

                semanticWarnings,
            },

            analysis: {
                unitsCreated: analysisUnits.length,

                totalUnits: analysisResult.totalUnits,
                omittedUnits: analysisResult.omittedUnits,
                omittedUnitIds: analysisResult.omittedUnitIds,

                unitIds: analysisUnits.map(
                    (unit) => unit.id
                ),

                assessments: validatedAssessments,

                unassessedUnitIds,
            },

            finalReview: {
                decision: finalReviewDecision,
                revisionCount,
                approvedForHandoff:
                    finalStatus === "approved_for_handoff",
            },

            // NEW: Generated and validated drafts
            releaseNotes: finalDrafts,
            releasePackage,
            exportFiles,
            // NEW: Warnings from the writing agent
            writerWarnings,
        };
        };

        if (selectedAudiences.length === 1) {
            return await runAudienceFlow(selectedAudiences[0]);
        }

        const internalOutcome = await runAudienceFlow("internal");
        const customerOutcome = await runAudienceFlow("customer");
        const toAudienceResult = (outcome: AudienceFlowResult) => {
            const {
                dateRange: _dateRange,
                totalRecords: _totalRecords,
                sources: _sources,
                correlation: _correlation,
                analysis: _analysis,
                releasePackage: _releasePackage,
                exportFiles: _exportFiles,
                ...audienceResult
            } = outcome;
            return audienceResult;
        };

        return {
            status: "audiences_processed",
            ...commonResultFields,
            audiences: {
                internal: toAudienceResult(internalOutcome),
                customer: toAudienceResult(customerOutcome),
            },
            releasePackages: {
                internal: internalOutcome.releasePackage ?? null,
                customer: customerOutcome.releasePackage ?? null,
            },
            exportFiles: {
                internal: internalOutcome.exportFiles ?? null,
                customer: customerOutcome.exportFiles ?? null,
            },
        };
    },
});
