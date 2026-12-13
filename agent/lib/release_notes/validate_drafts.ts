import type {
    ProductChangeAssessment,
} from "../analysis/types";
import type { ReleaseAudience } from "./select_approved_changes";

export interface ReleaseNoteDraft {
    unitId: string;
    title: string;
    body: string;
    evidenceRecordIds: string[];
}

const MAX_DRAFTS = 30;
const MAX_TITLE_LENGTH = 140;
const MAX_BODY_LENGTH = 1_200;
const MAX_EVIDENCE_IDS_PER_DRAFT = 12;
const MAX_WARNINGS = 20;
const MAX_WARNING_LENGTH = 300;

export function truncateCleanly(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;

    const minimumSentenceBoundary = Math.ceil(maxLength * 0.6);
    const sentenceBoundaryPattern = /[.!?](?=\s|$)|\n/g;
    let sentenceEnd = -1;
    let match: RegExpExecArray | null;

    while ((match = sentenceBoundaryPattern.exec(text)) !== null) {
        const end = match[0] === "\n" ? match.index : match.index + 1;
        if (end > maxLength) break;
        if (end >= minimumSentenceBoundary) sentenceEnd = end;
    }

    if (sentenceEnd >= 0) {
        return text.slice(0, sentenceEnd).trimEnd();
    }

    const wordBoundary = Math.max(
        text.lastIndexOf(" ", maxLength - 1),
        text.lastIndexOf("\n", maxLength - 1)
    );
    const end = wordBoundary > 0 ? wordBoundary : maxLength - 1;
    return `${text.slice(0, end).trimEnd()}…`;
}

export function validateReleaseNoteDrafts(
    approvedAssessments: ProductChangeAssessment[],
    drafts: ReleaseNoteDraft[],
    audience?: ReleaseAudience,
    truncationWarnings: string[] = [],
): ReleaseNoteDraft[] {
    if (drafts.length > MAX_DRAFTS) {
        throw new Error(`Writer returned more than ${MAX_DRAFTS} drafts.`);
    }

    const assessmentMap = new Map(
        approvedAssessments.map((assessment) => [
            assessment.unitId,
            assessment,
        ])
    );

    if (assessmentMap.size !== approvedAssessments.length) {
        throw new Error(
            "Duplicate approved assessment IDs."
        );
    }

    const seenUnitIds = new Set<string>();

    const boundedDrafts = drafts.map((draft) => {
        const title = truncateCleanly(draft.title, MAX_TITLE_LENGTH);
        const body = truncateCleanly(draft.body, MAX_BODY_LENGTH);
        if (title.length < draft.title.length) {
            truncationWarnings.push(
                `Draft ${draft.unitId} title was shortened to ${MAX_TITLE_LENGTH} characters.`
            );
        }
        if (body.length < draft.body.length) {
            truncationWarnings.push(
                `Draft ${draft.unitId} body was shortened to ${MAX_BODY_LENGTH} characters at a sentence or word boundary.`
            );
        }
        return {
            ...draft,
            title,
            body,
            evidenceRecordIds: [...new Set(draft.evidenceRecordIds)].slice(0, MAX_EVIDENCE_IDS_PER_DRAFT),
        };
    });

    for (const draft of boundedDrafts) {
        const assessment = assessmentMap.get(draft.unitId);

        if (!assessment) {
            throw new Error(
                `Draft references an unapproved unit: ${draft.unitId}`
            );
        }

        if (
            audience === "customer" &&
            (assessment.customerImpact === "internal_only" ||
                assessment.implementationStatus === "reverted" ||
                assessment.releaseStatus === "rolled_back" ||
                assessment.availability === "internal_only" ||
                assessment.availability === "beta_limited")
        ) {
            throw new Error(
                `Customer draft is blocked for internal, reverted, rolled-back, or private-beta change: ${draft.unitId}`
            );
        }

        if (seenUnitIds.has(draft.unitId)) {
            throw new Error(
                `Duplicate release note draft: ${draft.unitId}`
            );
        }

        seenUnitIds.add(draft.unitId);

        if (!draft.title.trim() || !draft.body.trim()) {
            throw new Error(
                `Empty release note draft: ${draft.unitId}`
            );
        }

        if (draft.evidenceRecordIds.length === 0) {
            throw new Error(
                `Draft has no evidence references: ${draft.unitId}`
            );
        }

        const approvedEvidenceIds = new Set(
            assessment.evidence.map((item) => item.recordId)
        );

        for (const recordId of draft.evidenceRecordIds) {
            if (!approvedEvidenceIds.has(recordId)) {
                throw new Error(
                    `Draft ${draft.unitId} references unapproved evidence: ${recordId}`
                );
            }
        }
    }

    const missingDrafts = approvedAssessments
        .filter((assessment) => !seenUnitIds.has(assessment.unitId))
        .map((assessment) => assessment.unitId);

    if (missingDrafts.length > 0) {
        throw new Error(
            `Writer omitted approved units: ${missingDrafts.join(", ")}`
        );
    }

    return boundedDrafts;
}

export function validateReleaseNoteWarnings(warnings: string[]): string[] {
    return warnings
        .slice(0, MAX_WARNINGS)
        .map((warning) => warning.slice(0, MAX_WARNING_LENGTH));
}

export function checkCustomerDraftSafety(
    approvedAssessments: ProductChangeAssessment[],
    drafts: ReleaseNoteDraft[]
): string[] {
    const assessmentIds = new Set(approvedAssessments.map((item) => item.unitId));
    const warnings: string[] = [];
    const internalReference = /\b[A-Z][A-Z0-9]+-\d+\b|\bPR\s*#?\s*\d+\b|#\d+/i;
    const implementationJargon = /\b5xx\b|\brefactor(?:ing)?\b|\bqueue\b|\bfeature[ -]flag\b/i;

    for (const draft of drafts) {
        if (!assessmentIds.has(draft.unitId)) continue;
        const copy = `${draft.title}\n${draft.body}`;
        if (internalReference.test(copy)) {
            warnings.push(`Customer draft ${draft.unitId} may expose an internal ticket or pull-request reference.`);
        }
        if (implementationJargon.test(copy)) {
            warnings.push(`Customer draft ${draft.unitId} may contain internal implementation jargon.`);
        }
    }

    return warnings;
}
