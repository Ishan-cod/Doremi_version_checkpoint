import type {
    EvidenceRecord,
    EvidenceActor,
    EvidenceScope,
    EvidenceTimestamps,
    EvidenceLifecycle,
} from "#subagents/data_collectors/lib/normalization/types.js";

export type CustomerImpact =
    | "customer_facing"
    | "internal_only"
    | "uncertain";

export type ImplementationStatus =
    | "merged"
    | "completed"
    | "in_progress"
    | "reverted"
    | "unknown";

export type ReleaseStatus =
    | "confirmed_released"
    | "reported_released"
    | "limited_rollout"
    | "not_released"
    | "rolled_back"
    | "unknown";

export type CustomerAvailability =
    | "all_users"
    | "plan_limited"
    | "beta_limited"
    | "internal_only"
    | "unknown";

export type CustomerAction =
    | "required"
    | "not_required"
    | "unknown";

export type Recommendation =
    | "customer_notes"
    | "internal_briefing"
    | "exclude"
    | "hold_for_review";

export interface CompactEvidenceRecord {
    id: string;

    source: string;
    kind: string;

    scope: EvidenceScope;

    externalId: string;

    title: string;
    description: string | null;

    url: string | null;

    author: EvidenceActor | null;

    providerStatus: string | null;

    labels: string[];

    timestamps: EvidenceTimestamps;

    lifecycle: EvidenceLifecycle;

    content: Record<string, unknown>;
}

export interface AnalysisRelationship {
    fromRecordId: string;
    toRecordId: string;

    type: "deterministic" | "semantic" | "uncertain";

    method: string;

    reference: string | null;

    confidence: "high" | "medium" | "low";

    rationale?: string;
}

export interface AnalysisUnit {
    id: string;

    recordIds: string[];

    evidence: CompactEvidenceRecord[];

    relationships: AnalysisRelationship[];

    omittedRecordCount: number;
}

export interface ProductChangeAssessment {
    unitId: string;

    changeTitle: string;
    summary: string;

    customerImpact: CustomerImpact;

    implementationStatus: ImplementationStatus;

    releaseStatus: ReleaseStatus;

    availability: CustomerAvailability;

    customerAction: CustomerAction;

    recommendation: Recommendation;

    confidence: "high" | "medium" | "low";

    /** Explicit human overrides recorded during release-note approval. */
    humanConfirmedRelease?: boolean;
    humanConfirmedAvailability?: "all_users" | "plan_limited";

    rationale: string;

    evidence: Array<{
        recordId: string;
        quote: string;
        supports:
        | "implementation"
        | "release_status"
        | "availability"
        | "rollback"
        | "customer_impact"
        | "customer_action";
    }>;

    contradictions: string[];

    missingInformation: string[];
}
