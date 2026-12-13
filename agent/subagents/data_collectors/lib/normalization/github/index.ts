import type {
  NormalizedEvidenceBundle,
  EvidenceRecord,
} from "../types";

import {
  asArray,
  asObject,
  asString,
} from "../utils";

import { normalizePullRequests } from "./pull_requests";
import { normalizeCommits } from "./commits";
import { normalizeIssues } from "./issues";
import { normalizeReleases } from "./releases";

export function normalizeGitHubCollection(
  input: Record<string, unknown>
): NormalizedEvidenceBundle {
  const repositoryData = asObject(input.repository);
  const dateRange = asObject(input.dateRange);

  const prData = asObject(input.pullRequests);
  const commitData = asObject(input.commits);
  const issueData = asObject(input.issues);
  const releaseData = asObject(input.releases);

  const collection = asObject(input.collection);

  const repository =
    asString(repositoryData.full_name) ?? "unknown/unknown";

  const collectedAt =
    asString(collection.collectedAt) ?? new Date().toISOString();

  const pullRequests = normalizePullRequests({
    repository,
    items: asArray(prData.items),
    details: asArray(prData.details),
    collectedAt,
  });

  const commits = normalizeCommits(
    repository,
    asArray(commitData.items),
    collectedAt
  );

  const issues = normalizeIssues(
    repository,
    asArray(issueData.items),
    collectedAt
  );

  const releaseWarnings: string[] = [];
  const releases = normalizeReleases(
    repository,
    asArray(releaseData.items),
    collectedAt,
    releaseWarnings,
  );

  const records: EvidenceRecord[] = [
    ...pullRequests,
    ...commits,
    ...issues,
    ...releases,
  ];

  const warnings = asArray(collection.warnings)
    .filter(
      (warning): warning is string =>
        typeof warning === "string"
    );
  warnings.push(...releaseWarnings);

  for (const pr of pullRequests) {
    const error = asString(pr.content.enrichmentError);

    if (error) {
      warnings.push(
        `PR ${pr.externalId}: ${error}`
      );
    }
  }

  return {
    schemaVersion: "1.0.0",

    repository: {
      fullName: repository,
      url: asString(repositoryData.html_url),

      // Retain original repository metadata.
      metadata: repositoryData,
    },

    dateRange: {
      since: asString(dateRange.since) ?? "",
      until: asString(dateRange.until) ?? "",
    },

    records,

    statistics: {
      total: records.length,
      pullRequests: pullRequests.length,
      commits: commits.length,
      issues: issues.length,
      releases: releases.length,
    },

    collection: {
      collectedAt,
      complete: warnings.length === 0,
      warnings: [...new Set(warnings)],
    },
  };
}
