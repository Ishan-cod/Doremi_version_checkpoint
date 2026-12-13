import type {
    ProductChangeAssessment,
} from "../analysis/types";

export type ReleaseAudience =
    | "customer"
    | "internal";

export interface SelectionInput {
    assessments: ProductChangeAssessment[];
    approvedUnitIds: string[];
    audience: ReleaseAudience;
}

export interface SelectionResult {
    audience: ReleaseAudience;

    selected: ProductChangeAssessment[];

    excluded: Array<{
        unitId: string;
        reasons: string[];
    }>;

    notApprovedUnitIds: string[];
}

function getEligibilityProblems(
    assessment: ProductChangeAssessment,
    audience: ReleaseAudience
): string[] {
    const reasons: string[] = [];
    const pmConfirmationApplies =
        assessment.humanConfirmedRelease === true &&
        ["reported_released", "unknown"].includes(assessment.releaseStatus);

    if (assessment.evidence.length === 0) {
        reasons.push("No verified supporting evidence.");
    }

    if (
        audience === "customer" &&
        assessment.confidence === "low" &&
        !pmConfirmationApplies
    ) {
        reasons.push(
            "Assessment confidence is too low; human review is required."
        );
    }

    if (audience === "customer") {
        if (assessment.recommendation === "exclude") {
            reasons.push("Assessment is explicitly excluded from publication.");
        } else if (
            assessment.recommendation !== "customer_notes" &&
            !(assessment.recommendation === "hold_for_review" && pmConfirmationApplies)
        ) {
            reasons.push(
                "Assessment is not approved for customer-facing notes."
            );
        }

        if (assessment.customerImpact !== "customer_facing") {
            reasons.push(
                "Change is not established as customer-facing."
            );
        }

        if (
            assessment.releaseStatus !== "confirmed_released" &&
            !pmConfirmationApplies
        ) {
            reasons.push(
                "Release status is not confirmed released."
            );
        }

        const confirmedAvailability =
            assessment.humanConfirmedAvailability ?? assessment.availability;

        if (
            !["all_users", "plan_limited"].includes(confirmedAvailability)
        ) {
            reasons.push("Customer availability is not public or plan-limited.");
        }

        if (
            assessment.availability === "plan_limited" &&
            assessment.humanConfirmedAvailability === "all_users"
        ) {
            reasons.push("PM confirmation cannot widen a plan-limited change to all users.");
        }

        if (
            assessment.implementationStatus === "reverted" ||
            ["rolled_back", "not_released", "limited_rollout"].includes(assessment.releaseStatus) ||
            assessment.customerImpact === "internal_only" ||
            assessment.availability === "internal_only" ||
            assessment.availability === "beta_limited"
        ) {
            reasons.push("Reverted, rolled-back, internal-only, or beta-limited changes cannot be included in customer notes.");
        }
    }

    if (audience === "internal") {
        if (
            ![
                "customer_notes",
                "internal_briefing",
                "hold_for_review",
            ].includes(assessment.recommendation)
        ) {
            reasons.push(
                "Assessment is excluded or requires further review."
            );
        }
    }

    return reasons;
}

export function selectApprovedAssessments({
    assessments,
    approvedUnitIds,
    audience,
}: SelectionInput): SelectionResult {
    const assessmentMap = new Map(
        assessments.map((assessment) => [
            assessment.unitId,
            assessment,
        ])
    );

    if (assessmentMap.size !== assessments.length) {
        throw new Error(
            "Duplicate assessment unit IDs were supplied."
        );
    }

    if (new Set(approvedUnitIds).size !== approvedUnitIds.length) {
        throw new Error(
            "Duplicate approval IDs were supplied."
        );
    }

    const unknownIds = approvedUnitIds.filter(
        (id) => !assessmentMap.has(id)
    );

    if (unknownIds.length > 0) {
        throw new Error(
            `Unknown approval IDs: ${unknownIds.join(", ")}`
        );
    }

    const approvedSet = new Set(approvedUnitIds);

    const selected: ProductChangeAssessment[] = [];

    const excluded: SelectionResult["excluded"] = [];

    for (const assessment of assessments) {
        if (!approvedSet.has(assessment.unitId)) {
            continue;
        }

        const reasons = getEligibilityProblems(
            assessment,
            audience
        );

        if (reasons.length > 0) {
            excluded.push({
                unitId: assessment.unitId,
                reasons,
            });

            continue;
        }

        selected.push(assessment);
    }



    const notApprovedUnitIds = assessments
        .filter(
            (assessment) =>
                !approvedSet.has(assessment.unitId)
        )
        .map((assessment) => assessment.unitId);

    return {
        audience,
        selected,
        excluded,
        notApprovedUnitIds,
    };
}
