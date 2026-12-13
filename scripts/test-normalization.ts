
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

import {
  collectGitHubRepository,
} from "../subagents/data_collectors/lib/github/collect.js";

import {
  collectSlackChannel,
} from "../subagents/data_collectors/lib/slack/messages/collect.js";

import {
  collectJiraProject,
} from "../subagents/data_collectors/lib/jira/issues/collect.js";

import {
  normalizeReleaseEvidence,
} from "../subagents/data_collectors/lib/normalization/release_evidence.js";

async function capture(
  name: string,
  collector: () => Promise<any>
) {
  try {
    console.log(`Collecting ${name}...`);

    const data = await collector();

    const warnings = data.collection?.warnings ?? [];

    return {
      status:
        data.collection?.complete === false || warnings.length
          ? "partial"
          : "success",
      data,
      warnings,
    };
  } catch (error) {
    console.error(`${name} failed:`, error);

    return {
      status: "failed",
      error: error instanceof Error
        ? error.message
        : String(error),
    };
  }
}

async function main() {
  const [
    repository,
    channelName,
    projectKey,
    since,
    until,
  ] = process.argv.slice(2);

  if (
    !repository ||
    !channelName ||
    !projectKey ||
    !since ||
    !until
  ) {
    throw new Error(
      "Usage: tsx scripts/test-normalization.ts " +
      "<owner/repo> <channel> <project> <since> <until>"
    );
  }

  const [github, slack, jira] = await Promise.all([
    capture("GitHub", () =>
      collectGitHubRepository({
        repository,
        since,
        until,
        maxPages: 1,
        maxDetailedPullRequests: 1,
      })
    ),

    capture("Slack", () =>
      collectSlackChannel({
        channelName,
        since,
        until,
        maxPages: 1,
        maxThreadRoots: 1,
      })
    ),

    capture("Jira", () =>
      collectJiraProject({
        projectKey,
        since,
        until,
        maxPages: 1,
        maxDetailedIssues: 2,
      })
    ),
  ]);

  console.log("\nAll collectors finished.");

  // Convert the results into the structure expected
  // by normalizeReleaseEvidence().
  const normalized = normalizeReleaseEvidence({
    dateRange: {
      since,
      until,
    },

    sources: {
      github,
      slack,
      jira,
    },
  });

  const serialized = JSON.stringify(normalized);

  const payloadBytes = Buffer.byteLength(
    serialized,
    "utf8"
  );

  const uniqueIds = new Set(
    normalized.records.map((record) => record.id)
  );

  const validation = {
    recordsHaveIds: normalized.records.every(
      (record) => Boolean(record.id)
    ),

    recordsHaveScope: normalized.records.every(
      (record) => Boolean(record.scope?.type)
    ),

    recordsHaveProvenance: normalized.records.every(
      (record) => Boolean(record.provenance?.provider)
    ),

    uniqueIds: uniqueIds.size === normalized.records.length,
  };

  console.log("\n========== NORMALIZATION RESULT ==========");

  console.log(JSON.stringify({
    statistics: normalized.statistics,

    sources: normalized.sources,

    collection: normalized.collection,

    validation,

    payload: {
      bytes: payloadBytes,
      megabytes: Number(
        (payloadBytes / 1024 / 1024).toFixed(3)
      ),
    },

    sampleRecords: normalized.records.slice(0, 5).map(
      (record) => ({
        id: record.id,
        source: record.source,
        kind: record.kind,
        title: record.title,
        scope: record.scope,
        url: record.url,
      })
    ),
  }, null, 2));

  console.log("\n==========================================");
}

main().catch((error) => {
  console.error("Normalization test failed:", error);
  process.exitCode = 1;
});
