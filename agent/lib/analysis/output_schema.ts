import { z } from "zod";

export const AnalysisOutputSchema = z.object({
  assessments: z.array(
    z.object({
      unitId: z.string(),

      changeTitle: z.string(),
      summary: z.string(),

      customerImpact: z.enum([
        "customer_facing",
        "internal_only",
        "uncertain",
      ]),

      implementationStatus: z.enum([
        "merged",
        "completed",
        "in_progress",
        "reverted",
        "unknown",
      ]),

      releaseStatus: z.enum([
        "confirmed_released",
        "reported_released",
        "limited_rollout",
        "not_released",
        "rolled_back",
        "unknown",
      ]),

      availability: z.enum([
        "all_users",
        "plan_limited",
        "beta_limited",
        "internal_only",
        "unknown",
      ]),

      customerAction: z.enum([
        "required",
        "not_required",
        "unknown",
      ]),

      recommendation: z.enum([
        "customer_notes",
        "internal_briefing",
        "exclude",
        "hold_for_review",
      ]),

      confidence: z.enum([
        "high",
        "medium",
        "low",
      ]),

      rationale: z.string(),

      evidence: z.array(
        z.object({
          recordId: z.string(),
          quote: z.string(),

          supports: z.enum([
            "implementation",
            "release_status",
            "availability",
            "rollback",
            "customer_impact",
            "customer_action",
          ]),
        })
      ),

      contradictions: z.array(z.string()),
      missingInformation: z.array(z.string()),
    })
  ),
});
