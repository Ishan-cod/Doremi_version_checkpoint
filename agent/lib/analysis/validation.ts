import type { EvidenceRecord } from
  "../../subagents/data_collectors/lib/normalization/types";

import type {
  AnalysisUnit,
  ProductChangeAssessment,
} from "./types";

// ==========================================
// Semantic decision validation
// ==========================================

export interface SemanticDecisionForValidation {
  candidateId: string;
  recordAId: string;
  recordBId: string;

  decision: "related" | "not_related" | "uncertain";

  confidence: "low" | "medium";

  rationale: string;

  evidence: {
    recordAQuote: string;
    recordBQuote: string;
  } | null;
}

function extractStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(extractStrings);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(extractStrings);
  }
  return [];
}

function normalizeEvidenceText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function containsEvidenceQuote(source: string, quote: string): boolean {
  const normalizedQuote = normalizeEvidenceText(quote);
  return normalizedQuote.length > 0 &&
    normalizeEvidenceText(source).includes(normalizedQuote);
}

const UI_CONTROL_PATTERN = /\b(?:button|btn|icon|menu|kebab|overflow|navigation|nav|toolbar|sidebar|tab|dropdown|modal|dialog|screen|page|view|settings? page|shortcut)\b/i;
const UI_CHANGE_PATTERN = /\b(?:mov(?:e|ed|es|ing)|relocat(?:e|ed)|renam(?:e|ed)|remov(?:e|ed)|no longer|instead of|now (?:in|under|at|located)|find (?:it|the)|change how (?:you|users?)|requires? (?:you|users?) to)\b/i;
const CODE_REFACTOR_PATTERN = /\b(?:helper|helpers|util|utils|service|module|class|function|method|handler|worker|queue|refactor(?:ed|ing)?|file|folder|directory|import|test|tests|spec|mock|fixture|script|package|dependency)\b|\.(?:ts|tsx|js|jsx|py|go|json|md)\b/i;

function extractCommentText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(extractCommentText);
  if (!value || typeof value !== "object") return [];

  const comment = value as Record<string, unknown>;
  const text = [comment.text, comment.body].filter(
    (item): item is string => typeof item === "string"
  );
  return [
    ...text,
    ...[comment.comments, comment.discussionComments, comment.replies]
      .flatMap(extractCommentText),
  ];
}

function customerFacingActionText(record: AnalysisUnit["evidence"][number]): string[] {
  const content = record.content as Record<string, unknown>;
  return [
    record.title,
    record.description ?? "",
    ...extractCommentText(content.comments),
    ...extractCommentText(content.discussionComments),
  ];
}

function findCustomerActionEvidence(
  records: AnalysisUnit["evidence"]
): { recordId: string; quote: string } | null {
  for (const record of records) {
    if (record.kind === "commit") continue;
    for (const sourceText of customerFacingActionText(record)) {
      const fragments = sourceText.split(/(?<=[.!?])\s+|\n+/);
      for (const fragment of fragments) {
        const text = fragment.trim();
        if (
          CODE_REFACTOR_PATTERN.test(text) ||
          !UI_CONTROL_PATTERN.test(text) ||
          !UI_CHANGE_PATTERN.test(text)
        ) {
          continue;
        }
        if (text.length <= MAX_EVIDENCE_QUOTE_LENGTH) {
          return { recordId: record.id, quote: text };
        }
        const matchIndex = Math.min(
          text.search(UI_CONTROL_PATTERN),
          text.search(UI_CHANGE_PATTERN)
        );
        const start = Math.max(0, matchIndex - 180);
        return {
          recordId: record.id,
          quote: text.slice(start, start + MAX_EVIDENCE_QUOTE_LENGTH).trim(),
        };
      }
    }
  }
  return null;
}

export function validateSemanticDecisions(
  records: EvidenceRecord[],
  decisions: SemanticDecisionForValidation[],
): SemanticDecisionForValidation[] {
  const recordMap = new Map(
    records.map((record) => [
      record.id,
      extractStrings(record).join("\n"),
    ])
  );

  return decisions.map((decision) => {
    if (decision.decision !== "related") {
      return decision;
    }

    const recordA = recordMap.get(decision.recordAId);
    const recordB = recordMap.get(decision.recordBId);

    const quoteA = decision.evidence?.recordAQuote.trim();
    const quoteB = decision.evidence?.recordBQuote.trim();

    const valid =
      Boolean(recordA) &&
      Boolean(recordB) &&
      Boolean(quoteA) &&
      Boolean(quoteB) &&
      containsEvidenceQuote(recordA!, quoteA!) &&
      containsEvidenceQuote(recordB!, quoteB!);

    if (valid) {
      return decision;
    }

    return {
      ...decision,
      decision: "uncertain" as const,
      confidence: "low" as const,
      rationale:
        "Supporting quotes could not be verified against the original records.",
    };
  });
}

// ==========================================
// Assessment evidence validation
// ==========================================

const MAX_ASSESSMENTS = 30;
const MAX_RATIONALE_LENGTH = 800;
const MAX_EVIDENCE_PER_ASSESSMENT = 12;
const MAX_EVIDENCE_QUOTE_LENGTH = 500;
const MAX_LIST_ITEMS = 10;

export interface AssessmentValidationResult {
  assessments: ProductChangeAssessment[];
  unassessedUnitIds: string[];
}

export function validateAnalysisAssessments(
  units: AnalysisUnit[],
  assessments: ProductChangeAssessment[],
): AssessmentValidationResult {
  const unitMap = new Map(
    units.map((unit) => [unit.id, unit])
  );

  const seenUnitIds = new Set<string>();

  const validatedAssessments = assessments.slice(0, MAX_ASSESSMENTS).map(
    (assessment) => {
      const unit = unitMap.get(assessment.unitId);

      if (!unit) {
        throw new Error(
          `Analysis Agent referenced unknown unit: ${assessment.unitId}`
        );
      }

      if (seenUnitIds.has(assessment.unitId)) {
        throw new Error(
          `Analysis Agent returned duplicate assessment for: ${assessment.unitId}`
        );
      }

      seenUnitIds.add(assessment.unitId);

      const verifiedEvidence = assessment.evidence
        .slice(0, MAX_EVIDENCE_PER_ASSESSMENT)
        .filter((citation) => {
          if (!citation.quote.trim()) {
            return false;
          }

          const record = unit.evidence.find(
            (item) => item.id === citation.recordId
          );

          if (!record) {
            return false;
          }

          const sourceText = extractStrings(record).join("\n");

          return containsEvidenceQuote(sourceText, citation.quote);
        })
        .map((citation) => ({
          ...citation,
          quote: citation.quote.slice(0, MAX_EVIDENCE_QUOTE_LENGTH),
        }));

      const customerActionEvidence = findCustomerActionEvidence(unit.evidence);
      const hasVerifiedCustomerActionQuote = verifiedEvidence.some(
        (citation) => citation.supports === "customer_action"
      );
      const customerAction =
        assessment.customerImpact === "customer_facing" && customerActionEvidence
          ? "required" as const
          : assessment.customerAction === "required" && !hasVerifiedCustomerActionQuote
            ? "unknown" as const
            : assessment.customerAction;
      const evidenceWithCustomerAction =
        assessment.customerImpact === "customer_facing" &&
        customerActionEvidence &&
        !hasVerifiedCustomerActionQuote
          ? [
              ...verifiedEvidence.slice(0, MAX_EVIDENCE_PER_ASSESSMENT - 1),
              {
                ...customerActionEvidence,
                supports: "customer_action" as const,
              },
            ]
          : verifiedEvidence;

      const needsReview =
        verifiedEvidence.length !== assessment.evidence.length ||
        verifiedEvidence.length === 0;

      const hasVerifiedReleaseQuote = verifiedEvidence.some(
        (citation) => citation.supports === "release_status"
      );
      const releaseStatus =
        assessment.releaseStatus === "confirmed_released" &&
        !hasVerifiedReleaseQuote
          ? "unknown" as const
          : assessment.releaseStatus;
      const restrictedCustomerChange =
        assessment.implementationStatus === "reverted" ||
        assessment.releaseStatus === "rolled_back" ||
        assessment.customerImpact === "internal_only" ||
        assessment.availability === "internal_only" ||
        assessment.availability === "beta_limited";
      const recommendation =
        (restrictedCustomerChange && assessment.recommendation === "customer_notes") ||
        (assessment.releaseStatus === "confirmed_released" && !hasVerifiedReleaseQuote)
          ? "hold_for_review" as const
          : assessment.recommendation;
      const additionalMissingInformation = [
        ...(needsReview
          ? ["Supporting evidence quotes were missing or could not be verified against the source records."]
          : []),
        ...(assessment.releaseStatus === "confirmed_released" && !hasVerifiedReleaseQuote
          ? ["A confirmed release requires a verified release-status quotation."]
          : []),
        ...(restrictedCustomerChange && assessment.recommendation === "customer_notes"
          ? ["Internal, reverted, rolled-back, or private-beta changes cannot be recommended for customer notes."]
          : []),
      ];

      return {
        ...assessment,

        rationale: assessment.rationale.slice(0, MAX_RATIONALE_LENGTH),
        releaseStatus,
        recommendation,
        contradictions: assessment.contradictions.slice(0, MAX_LIST_ITEMS),
        missingInformation: assessment.missingInformation.slice(
          0,
          MAX_LIST_ITEMS
        ),
        evidence: evidenceWithCustomerAction,
        customerAction,

        ...(needsReview
          ? { confidence: "low" as const }
          : {}),
        ...(additionalMissingInformation.length > 0
          ? {
              missingInformation: [
                ...new Set([
                  ...assessment.missingInformation,
                  ...additionalMissingInformation,
                ]),
              ].slice(0, MAX_LIST_ITEMS),
            }
          : {}),
      };
    }
  );

  const unassessedUnitIds = units
    .filter((unit) => !seenUnitIds.has(unit.id))
    .map((unit) => unit.id);

  return {
    assessments: validatedAssessments,
    unassessedUnitIds,
  };
}
