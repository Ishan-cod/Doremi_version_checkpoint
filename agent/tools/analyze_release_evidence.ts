
import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";

import type {
    EvidenceRecord,
} from "#subagents/data_collectors/lib/normalization/types.js";

import type {
    EvidenceGroup,
} from "../lib/correlation/types";

import type {
    AnalysisUnit,
} from "../lib/analysis/types";

import {
    buildAnalysisUnits,
} from "../lib/analysis/build_analysis_units";
import { AnalysisOutputSchema } from "#lib/analysis/output_schema.js";



export default defineWorkflowTool({
    description: `
    Analyze normalized release evidence.

    Receives GitHub, Slack and Jira evidence records,
    deterministic correlation groups and semantic decisions.

    Builds compact analysis units and delegates product-change
    assessment to the analysis_agent specialist.

    Returns structured assessments with verified supporting
    quotations.

    Does not collect data or generate release notes.
  `,

    inputSchema: z.object({
        records: z.array(z.unknown()).max(1000),

        deterministicGroups: z.array(z.unknown())
            .default([]),

        semanticDecisions: z.array(z.unknown())
            .default([]),

        maxUnits: z.number()
            .int()
            .min(1)
            .max(30)
            .default(15),
    }),

    async execute({
        records,
        deterministicGroups,
        semanticDecisions,
        maxUnits,
    }, ctx) {
        "use workflow";

        const unitsResult = buildAnalysisUnits({
            records: records as EvidenceRecord[],

            deterministicGroups:
                deterministicGroups as EvidenceGroup[],

            semanticDecisions: semanticDecisions as any[],

            maxUnits,
        });

        const units = unitsResult.units;

        if (units.length === 0) {
            return {
                assessments: [],

                statistics: {
                    totalUnits: 0,
                    analyzed: 0,
                    omitted: 0,
                    customerNotes: 0,
                    internalBriefings: 0,
                    reviewRequired: 0,
                },

                warnings: ["No analysis units were available."],
            };
        }

        // The subagent has no access to collection APIs.
        // It receives only compact evidence prepared by the builder.
        const analysisMessage = [
            "Analyze the following product-change evidence units.",
            "",
            "Return one assessment for every supplied unit.",
            "Use only the supplied evidence.",
            "Do not generate release notes.",
            "",
            JSON.stringify({ units }),
        ].join("\n");

        const response = await ctx.agent("analysis_agent").send(
            analysisMessage,
            {
                outputSchema: AnalysisOutputSchema,
                signal: ctx.abortSignal,
            }
        );

        const childResult = await response.result();

        if (childResult.status === "failed") {
            throw new Error(
                `Analysis Agent failed: ${childResult.error?.message ?? "Unknown error"
                }`
            );
        }

        if (!childResult.data) {
            throw new Error(
                "Analysis Agent returned no structured data."
            );
        }

        const parsed = AnalysisOutputSchema.parse(
            childResult.data
        );

        const unitMap = new Map<string, AnalysisUnit>(
            units.map((unit) => [unit.id, unit])
        );

        const warnings: string[] = [];

        // Index the actual evidence supplied to the model.
        const evidenceText = new Map<string, string>();

        function collectStrings(
            value: unknown,
            output: string[]
        ): void {
            if (typeof value === "string") {
                output.push(value);
                return;
            }

            if (Array.isArray(value)) {
                for (const item of value) {
                    collectStrings(item, output);
                }
                return;
            }

            if (typeof value === "object" && value !== null) {
                for (const child of Object.values(
                    value as Record<string, unknown>
                )) {
                    collectStrings(child, output);
                }
            }
        }

        for (const unit of units) {
            for (const record of unit.evidence) {
                const strings: string[] = [];

                collectStrings(record, strings);

                evidenceText.set(
                    record.id,
                    strings.join("\n")
                );
            }
        }

        const assessments = [];

        for (const assessment of parsed.assessments) {
            const unit = unitMap.get(assessment.unitId);

            if (!unit) {
                warnings.push(
                    `Unknown analysis unit: ${assessment.unitId}`
                );
                continue;
            }

            const validEvidence = assessment.evidence.filter(
                (item) => {
                    const text = evidenceText.get(item.recordId);

                    return Boolean(
                        text &&
                        text.includes(item.quote)
                    );
                }
            );

            let result = {
                ...assessment,
                evidence: validEvidence,
            };

            if (
                validEvidence.length === 0 &&
                assessment.recommendation !== "exclude"
            ) {
                result.recommendation = "hold_for_review";
                result.confidence = "low";

                result.rationale +=
                    " No supporting quotation could be verified.";
            }

            const hasSupport = (type: string) =>
                validEvidence.some(
                    (item) => item.supports === type
                );

            // A released claim needs explicit release evidence.
            if (
                result.releaseStatus === "confirmed_released" &&
                !hasSupport("release_status")
            ) {
                result.releaseStatus = "unknown";
                result.recommendation = "hold_for_review";

                warnings.push(
                    `${unit.id}: confirmed release lacked verifiable release evidence.`
                );
            }

            if (
                result.releaseStatus === "rolled_back" &&
                !hasSupport("rollback")
            ) {
                result.releaseStatus = "unknown";
                result.recommendation = "hold_for_review";
            }

            if (
                result.availability !== "unknown" &&
                !hasSupport("availability")
            ) {
                result.availability = "unknown";
                result.recommendation = "hold_for_review";
            }

            if (
                result.customerAction === "required" &&
                !hasSupport("customer_action")
            ) {
                result.customerAction = "unknown";
            }

            // Don't recommend public notes without sufficient
            // customer-facing and release evidence.
            if (
                result.recommendation === "customer_notes" &&
                (
                    result.customerImpact !== "customer_facing" ||
                    ![
                        "confirmed_released",
                        "limited_rollout",
                    ].includes(result.releaseStatus) ||
                    result.availability === "unknown"
                )
            ) {
                result.recommendation = "hold_for_review";
            }

            if (unit.omittedRecordCount > 0) {
                result.recommendation = "hold_for_review";

                warnings.push(
                    `${unit.id}: ${unit.omittedRecordCount} related records were omitted from the analysis input.`
                );
            }

            assessments.push({
                ...result,
                recordIds: unit.recordIds,
            });
        }

        const returnedUnitIds = new Set(
            assessments.map((item) => item.unitId)
        );

        const unassessedUnitIds = units
            .filter((unit) => !returnedUnitIds.has(unit.id))
            .map((unit) => unit.id);

        if (unassessedUnitIds.length > 0) {
            warnings.push(
                `${unassessedUnitIds.length} analysis units received no assessment.`
            );
        }

        if (unitsResult.omittedUnits > 0) {
            warnings.push(
                `${unitsResult.omittedUnits} analysis units were not included because of the maxUnits limit.`
            );
        }

        return {
            assessments,

            unassessedUnitIds,

            omittedUnitIds: unitsResult.omittedUnitIds,

            statistics: {
                totalUnits: unitsResult.totalUnits,

                analyzed: assessments.length,

                omitted: unitsResult.omittedUnits,

                customerNotes: assessments.filter(
                    (item) => item.recommendation === "customer_notes"
                ).length,

                internalBriefings: assessments.filter(
                    (item) => item.recommendation === "internal_briefing"
                ).length,

                reviewRequired: assessments.filter(
                    (item) => item.recommendation === "hold_for_review"
                ).length,
            },

            warnings: [...new Set(warnings)],

            analysisComplete:
                unitsResult.omittedUnits === 0 &&
                unassessedUnitIds.length === 0 &&
                warnings.length === 0,
        };
    },
});
