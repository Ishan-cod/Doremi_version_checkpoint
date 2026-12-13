import type {
    ProductChangeAssessment,
} from "../analysis/types";

import type {
    ReleaseAudience,
} from "./select_approved_changes";

export interface ReleasePackageDraft {
    unitId: string;
    title: string;
    body: string;
    evidenceRecordIds: string[];

    metadata: Pick<
        ProductChangeAssessment,
        | "customerImpact"
        | "implementationStatus"
        | "releaseStatus"
        | "availability"
        | "customerAction"
        | "confidence"
    > & {
        humanConfirmedRelease?: boolean;
        humanConfirmedAvailability?: "all_users" | "plan_limited" | null;
    };
}

export interface ReleasePackageInput {
    audience: ReleaseAudience;

    since: string;
    until: string;

    drafts: ReleasePackageDraft[];

    approvedForHandoff: boolean;

    finalReviewDecision:
        | "approved"
        | "approved_after_revision";

    revisionCount: number;

    generatedAt: string;
}

function formatAvailability(value: string): string {
    const labels: Record<string, string> = {
        all_users: "Available to all users",
        plan_limited: "Limited to eligible plans",
        beta_limited: "Limited beta availability",
        internal_only: "Internal only",
        unknown: "Not confirmed",
    };

    return labels[value] ?? "Not confirmed";
}

function formatCustomerAction(value: string): string {
    const labels: Record<string, string> = {
        required: "Action required",
        not_required: "No action required",
        unknown: "Action requirements not confirmed",
    };

    return labels[value] ?? "Action requirements not confirmed";
}

function formatReleaseStatus(value: string): string {
    const labels: Record<string, string> = {
        confirmed_released: "Confirmed released",
        reported_released: "Reported as released",
        limited_rollout: "Limited rollout",
        not_released: "Not released",
        rolled_back: "Rolled back",
        unknown: "Unknown",
    };

    return labels[value] ?? "Unknown";
}

export function buildReleasePackage(
    input: ReleasePackageInput
) {
    if (!input.approvedForHandoff) {
        throw new Error(
            "Cannot package drafts that are not approved for handoff."
        );
    }

    if (
        input.finalReviewDecision !== "approved" &&
        input.finalReviewDecision !== "approved_after_revision"
    ) {
        throw new Error(
            "Invalid final review decision."
        );
    }

    if (input.drafts.length === 0) {
        throw new Error(
            "Cannot create an empty release package."
        );
    }

    if (
        new Set(input.drafts.map((draft) => draft.unitId)).size
        !== input.drafts.length
    ) {
        throw new Error(
            "Duplicate draft unit IDs."
        );
    }

    for (const draft of input.drafts) {
        if (
            !draft.title.trim() ||
            !draft.body.trim() ||
            draft.evidenceRecordIds.length === 0
        ) {
            throw new Error(
                `Invalid release note draft: ${draft.unitId}`
            );
        }

        if (
            new Set(draft.evidenceRecordIds).size !==
            draft.evidenceRecordIds.length
        ) {
            throw new Error(
                `Duplicate evidence references: ${draft.unitId}`
            );
        }
    }

    const audienceLabel =
        input.audience === "customer"
            ? "Customer release notes"
            : "Internal product briefing";

    const formatDraft = (draft: ReleasePackageDraft): string => {
        const badges: string[] = [];
        if (
            input.audience === "internal" &&
            (draft.metadata.implementationStatus === "reverted" ||
                draft.metadata.releaseStatus === "rolled_back")
        ) {
            badges.push("[ROLLED BACK]");
        }
        if (
            input.audience === "internal" &&
            (draft.metadata.availability === "beta_limited" ||
                draft.metadata.releaseStatus === "limited_rollout")
        ) {
            badges.push("[LIMITED BETA]");
        }
        if (
            input.audience === "internal" &&
            (draft.metadata.confidence === "low" ||
                draft.metadata.releaseStatus === "reported_released" ||
                draft.metadata.releaseStatus === "unknown" ||
                draft.metadata.availability === "unknown")
        ) {
            badges.push("[NEEDS VERIFICATION]");
        }

        const heading = [...badges, draft.title].join(" ");
        const availability = input.audience === "customer"
            ? draft.metadata.humanConfirmedAvailability ?? draft.metadata.availability
            : draft.metadata.availability;
        const lines = [
            `## ${heading}`,
            "",
            draft.body,
            "",
            `**Availability:** ${formatAvailability(
                availability
            )}`,
            `**Customer action:** ${formatCustomerAction(
                draft.metadata.customerAction
            )}`,
        ];

        // Keep implementation details out of customer-facing notes.
        if (input.audience === "internal") {
            lines.push(
                `**Implementation:** ${draft.metadata.implementationStatus}`,
                `**Release status:** ${formatReleaseStatus(draft.metadata.releaseStatus)}${draft.metadata.humanConfirmedRelease ? " (PM confirmed live)" : ""}`,
                `**Customer impact:** ${draft.metadata.customerImpact}`,
                `**Confidence:** ${draft.metadata.confidence}`,
                `**Evidence references:** ${draft.evidenceRecordIds.join(", ")}`
            );
        }

        return lines.join("\n");
    };

    // Customer copy leads with tasks the reader needs to take.
    const markdownSections = input.audience === "customer"
        ? (() => {
            const actionNeeded = input.drafts.filter(
                (draft) => draft.metadata.customerAction === "required"
            );
            const newAndImproved = input.drafts.filter(
                (draft) => draft.metadata.customerAction !== "required"
            );
            return [
                ...(actionNeeded.length > 0
                    ? [
                        "## Action needed",
                        "",
                        actionNeeded.map(formatDraft).join("\n\n---\n\n"),
                        "",
                    ]
                    : []),
                ...(newAndImproved.length > 0
                    ? [
                        "## What's new & improved",
                        "",
                        newAndImproved.map(formatDraft).join("\n\n---\n\n"),
                        "",
                    ]
                    : []),
            ];
        })()
        : input.drafts.map(formatDraft);

    const markdown = [
        `# ${audienceLabel}`,
        "",
        `**Evidence collection window:** ${input.since} to ${input.until}`,
        `**Generated at:** ${input.generatedAt}`,
        `**Review:** ${input.finalReviewDecision}`,
        "",
        "---",
        "",
        markdownSections.join("\n\n---\n\n"),
        "",
    ].join("\n");

    // Structured output retains complete audit metadata.
    const manifest = {
        schemaVersion: "1.0.0",
        packageStatus: "ready_for_handoff",

        audience: input.audience,

        evidenceCollectionWindow: {
            since: input.since,
            until: input.until,
        },

        generatedAt: input.generatedAt,

        review: {
            decision: input.finalReviewDecision,
            revisionCount: input.revisionCount,
            approvedForHandoff: true,
        },

        drafts: input.drafts,
    };

    return {
        manifest,
        markdown,
        json: JSON.stringify(manifest, null, 2),
    };
}
