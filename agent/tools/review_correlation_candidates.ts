
import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";

const CandidateRecordSchema = z.object({
  id: z.string(),
  source: z.string(),
  kind: z.string(),
  title: z.string(),
  description: z.string(),
  context: z.string(),
  url: z.string().nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

const CandidateSchema = z.object({
  candidateId: z.string(),
  lexicalScore: z.number(),
  sharedTerms: z.array(z.string()),

  left: CandidateRecordSchema,
  right: CandidateRecordSchema,
});

const EvidenceQuoteSchema = z.object({
  recordId: z.string(),
  quote: z.string().max(300),
});

const CorrelationOutputSchema = z.object({
  decisions: z.array(
    z.object({
      candidateId: z.string(),

      decision: z.enum([
        "related",
        "not_related",
        "uncertain",
      ]),

      confidence: z.enum([
        "medium",
        "low",
      ]),

      rationale: z.string().max(500),

      evidence: z.array(
        EvidenceQuoteSchema
      ).max(4),
    })
  ).max(20),
});

export default defineWorkflowTool({
  description: `
    Review candidate cross-source evidence relationships using
    the evidence_correlator subagent.

    Only use after deterministic correlation and candidate
    generation have completed.

    Returns suggested relationships, not confirmed facts.

    Does not collect external data or generate release notes.
  `,

  inputSchema: z.object({
    candidates: z.array(CandidateSchema).max(20),
  }),

  async execute({ candidates }, ctx) {
    "use workflow";

    if (candidates.length === 0) {
      return {
        decisions: [],
        statistics: {
          candidates: 0,
          related: 0,
          unrelated: 0,
          uncertain: 0,
        },
        warnings: [],
      };
    }

    const agent = ctx.agent("evidence_correlator");

    const response = await agent.send(
      [
        "Evaluate the following candidate evidence pairs.",
        "Return one structured decision per candidate.",
        "Do not invent information or quotations.",
        "",
        JSON.stringify({ candidates }),
      ].join("\n"),

      {
        outputSchema: CorrelationOutputSchema,
        signal: ctx.abortSignal,
      }
    );

    const {
      data,
      status,
      error,
      reply,
    } = await response.result();

    if (status === "failed") {
      throw new Error(
        `Evidence correlation failed: ${error?.message ?? reply ?? "Unknown error"}`
      );
    }

    if (status !== "completed" || !data) {
      throw new Error(
        `Evidence correlator returned status: ${status}`
      );
    }

    const candidateMap = new Map(
      candidates.map((candidate) => [
        candidate.candidateId,
        candidate,
      ])
    );

    const warnings: string[] = [];

    const decisions = data.decisions.flatMap((decision) => {
      const candidate = candidateMap.get(decision.candidateId);

      if (!candidate) {
        warnings.push(
          `Unknown candidate returned: ${decision.candidateId}`
        );
        return [];
      }

      const records = [
        candidate.left,
        candidate.right,
      ];

      const textById = new Map(
        records.map((record) => [
          record.id,
          [
            record.title,
            record.description,
            record.context,
          ].join("\n"),
        ])
      );

      // Validate quotations against the actual input.
      const validEvidence = decision.evidence.filter(
        (item) => {
          const text = textById.get(item.recordId);

          return Boolean(
            text &&
            item.quote.trim() &&
            text.includes(item.quote)
          );
        }
      );

      const quotedRecordIds = new Set(
        validEvidence.map((item) => item.recordId)
      );

      let finalDecision = decision.decision;
      let finalConfidence = decision.confidence;
      let rationale = decision.rationale;

      // A related decision requires evidence from BOTH records.
      if (
        finalDecision === "related" &&
        (
          !quotedRecordIds.has(candidate.left.id) ||
          !quotedRecordIds.has(candidate.right.id)
        )
      ) {
        finalDecision = "uncertain";
        finalConfidence = "low";

        rationale =
          "Insufficient verifiable supporting quotations. " +
          decision.rationale;

        warnings.push(
          `Candidate ${candidate.candidateId} was downgraded because its supporting quotations could not be verified.`
        );
      }

      return [{
        candidateId: candidate.candidateId,

        recordIds: [
          candidate.left.id,
          candidate.right.id,
        ],

        sources: [
          candidate.left.source,
          candidate.right.source,
        ],

        decision: finalDecision,
        confidence: finalConfidence,
        rationale,

        evidence: validEvidence,
      }];
    });

    const decided = new Set(
      decisions.map((decision) => decision.candidateId)
    );

    const missing = candidates.filter(
      (candidate) => !decided.has(candidate.candidateId)
    );

    if (missing.length > 0) {
      warnings.push(
        `${missing.length} candidate decisions were not returned.`
      );
    }

    return {
      decisions,

      statistics: {
        candidates: candidates.length,
        decisionsReturned: decisions.length,

        related: decisions.filter(
          (d) => d.decision === "related"
        ).length,

        unrelated: decisions.filter(
          (d) => d.decision === "not_related"
        ).length,

        uncertain: decisions.filter(
          (d) => d.decision === "uncertain"
        ).length,
      },

      warnings,
    };
  },
});
