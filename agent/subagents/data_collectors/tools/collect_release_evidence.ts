
import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  collectGitHubRepository,
} from "../lib/github/collect";

import {
  normalizeReleaseEvidence,
} from "../lib/normalization/release_evidence";

import {
  collectSlackChannel,
} from "../lib/slack/messages/collect";

import {
  collectJiraProject,
} from "../lib/jira/issues/collect";

import {
  correlateEvidence,
} from "../../../lib/correlation/correlate";

import {
  buildCorrelationCandidates,
} from "../../../lib/correlation/candidate_generator";

const schema = z.object({
  since: z.string().min(1),
  until: z.string().min(1),

  github: z.object({
    repository: z.string().min(1),
    maxPages: z.number().int().min(1).max(10).default(1),
    maxDetailedPullRequests: z.number()
      .int().min(0).max(10).default(1),
  }).optional(),

  slack: z.object({
    channelName: z.string().min(1),
    maxPages: z.number().int().min(1).max(10).default(1),
    maxThreadRoots: z.number().int().min(0).max(20).default(1),
  }).optional(),

  jira: z.object({
    projectKey: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    maxPages: z.number().int().min(1).max(10).default(1),
    maxDetailedIssues: z.number()
      .int().min(0).max(25).default(2),
  }).optional(),
}).superRefine((input, ctx) => {
  if (!input.github && !input.slack && !input.jira) {
    ctx.addIssue({
      code: "custom",
      message: "At least one data source must be supplied.",
    });
  }
});

type SourceStatus = "success" | "partial" | "failed" | "skipped";

interface SourceResult {
  status: SourceStatus;
  data?: unknown;
  error?: string;
  warnings?: string[];
}

async function runSource<T>(
  collector: () => Promise<T>
): Promise<SourceResult> {
  try {
    const data = await collector() as any;

    const warnings: string[] =
      Array.isArray(data?.collection?.warnings)
        ? data.collection.warnings
        : [];

    const complete = data?.collection?.complete !== false;

    return {
      status: complete && warnings.length === 0
        ? "success"
        : "partial",
      data,
      warnings,
    };
  } catch (error) {
    return {
      status: "failed",
      error: error instanceof Error
        ? error.message
        : String(error),
    };
  }
}

function skipped(reason: string): SourceResult {
  return {
    status: "skipped",
    error: reason,
  };
}

export default defineTool({
  description: `
    Collect release-related evidence from multiple sources.

    Supports GitHub repositories, Slack channels and Jira projects.

    Each source is independently collected. Sources run concurrently.
    A failure in one source does not discard successful results
    from other sources.

    Returns original source results, statistics, warnings and errors.
    Does not normalize, analyze or summarize the evidence.
  `,

  inputSchema: schema,

  async execute(input) {
    const start = Date.parse(input.since);
    const end = Date.parse(input.until);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error("Invalid collection date range.");
    }

    // Run all requested source collectors concurrently.
    const [github, slack, jira] = await Promise.all([
      input.github
        ? runSource(() =>
          collectGitHubRepository({
            ...input.github!,
            since: input.since,
            until: input.until,
          })
        )
        : Promise.resolve(
          skipped("GitHub was not requested.")
        ),

      input.slack
        ? runSource(() =>
          collectSlackChannel({
            ...input.slack!,
            since: input.since,
            until: input.until,
          })
        )
        : Promise.resolve(
          skipped("Slack was not requested.")
        ),

      input.jira
        ? runSource(() =>
          collectJiraProject({
            ...input.jira!,
            since: input.since,
            until: input.until,
          })
        )
        : Promise.resolve(
          skipped("Jira was not requested.")
        ),
    ]);

    const results = {
      github,
      slack,
      jira,
    };

    const statuses = Object.values(results);

    const requested = statuses.filter(
      (result) => result.status !== "skipped"
    ).length;

    const successful = statuses.filter(
      (result) => result.status === "success"
    ).length;

    const partial = statuses.filter(
      (result) => result.status === "partial"
    ).length;

    const failed = statuses.filter(
      (result) => result.status === "failed"
    ).length;

    const skippedCount = statuses.filter(
      (result) => result.status === "skipped"
    ).length;

    const collectionResult = {
      schemaVersion: "1.0.0",

      dateRange: {
        since: input.since,
        until: input.until,
      },

      // Original outputs from individual collectors.
      sources: results,

      statistics: {
        requested,
        successful,
        partial,
        failed,
        skipped: skippedCount,
      },

      collection: {
        collectedAt: new Date().toISOString(),
        complete: failed === 0 && partial === 0,
        hasUsableData: successful + partial > 0,
      },
    };


    const normalizedEvidence =
      normalizeReleaseEvidence(collectionResult);

    const correlation = correlateEvidence(
      normalizedEvidence.records
    );

    const semanticCandidates = buildCorrelationCandidates(
      normalizedEvidence.records,
      correlation,
      20,
      3
    );

    const result = {
      ...normalizedEvidence,

      // Explicit relationships.
      correlation,

      // Potential relationships that need LLM judgment.
      semanticCandidates,
    };

    const serialized = JSON.stringify(result);

    const payloadBytes = Buffer.byteLength(
      serialized,
      "utf8"
    );

    console.info(
      `[Collection] Final payload: ${(payloadBytes / 1024 / 1024).toFixed(2)
      } MB`
    );

    console.info(
      `[Correlation] Deterministic groups: ${correlation.statistics.groups
      }, semantic candidates: ${semanticCandidates.length}`
    );

    return result;
  },
});
