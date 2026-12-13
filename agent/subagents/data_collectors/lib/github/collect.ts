import { emptyPage } from "./client";
import { getRepository } from "./repository";
import { listPullRequests } from "./pull_requests/list";
import { getPullRequest } from "./pull_requests/details";
import { getPRCommits } from "./pull_requests/commits";
import { getPRReviews } from "./pull_requests/reviews";
import { getPRReviewComments } from "./pull_requests/review_comments";
import { getPRDiscussionComments } from "./pull_requests/discussion_comments";
import { listCommits } from "./commits/list";
import { listIssues } from "./issues/list";
import { normalizeGitHubCollection } from "../normalization/github";
import { getPRFiles } from "./pull_requests/files";
import { listReleases } from "./releases/list";

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (index < items.length) {
        const current = index++;
        results[current] = await fn(items[current]);
      }
    })
  );

  return results;
}

export interface GitHubCollectionInput {
  repository: string;
  since: string;
  until: string;
  maxPages?: number;
  maxDetailedPullRequests?: number;
  includeCodeReviews?: boolean;
  includePRCommits?: boolean;
}

export async function collectGitHubRepository({
  repository,
  since,
  until,
  maxPages = 2,
  maxDetailedPullRequests = 15,
  includeCodeReviews = false,
  includePRCommits = false,
}: GitHubCollectionInput) {
  const parts = repository
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .replace(/\/$/, "")
    .split("/");

  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Invalid GitHub repository.");
  }

  const [owner, repo] = parts;

  const start = Date.parse(since);
  const end = Date.parse(until);

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new Error("Invalid date range.");
  }

  const warnings: string[] = [];
  if (!process.env.GITHUB_TOKEN) {
    warnings.push(
      "GITHUB_TOKEN is not set; using unauthenticated GitHub rate limits."
    );
  }

  // 1. Collect independent listings in parallel.
  const [repositoryInfo, pullRequests, commits, issues, releasesResult] = await Promise.all([
    getRepository(owner, repo),
    listPullRequests(owner, repo, since, until, maxPages),
    listCommits(owner, repo, since, until, maxPages),
    listIssues(owner, repo, since, maxPages, until),
    listReleases(owner, repo).then(
      (result) => ({ result, error: null as string | null }),
      (error: unknown) => ({
        result: { items: [], pagesFetched: 0, truncated: false },
        error: error instanceof Error ? error.message : String(error),
      })
    ),
  ]);

  const releases = releasesResult.result.items.filter((release: any) => {
    if (
      !release ||
      typeof release !== "object" ||
      typeof release.tag_name !== "string" ||
      release.tag_name.trim().length === 0
    ) {
      warnings.push("Skipped malformed GitHub release without a tag name.");
      return false;
    }
    if (typeof release.published_at !== "string" || !release.published_at.trim()) return true;
    const published = Date.parse(release.published_at);
    if (!Number.isFinite(published)) return true;
    return published >= start && published <= end;
  });
  if (releasesResult.error) {
    warnings.push(`GitHub Releases could not be collected: ${releasesResult.error}`);
  }
  if (releasesResult.result.truncated) {
    warnings.push("GitHub Releases listing is capped at the latest 10 releases.");
  }

  // 2. Prioritize merged PRs (most relevant to release notes) before slicing.
  const prioritizedPRs = [...pullRequests.items].sort((a: any, b: any) => {
    const aMerged = a.merged_at ? 1 : 0;
    const bMerged = b.merged_at ? 1 : 0;
    if (aMerged !== bMerged) return bMerged - aMerged;
    return Date.parse(b.updated_at ?? 0) - Date.parse(a.updated_at ?? 0);
  });

  const selectedPRs = prioritizedPRs.slice(0, maxDetailedPullRequests);

  // 3. Lightweight, conditional PR enrichment.
  const pullRequestDetails = await mapLimit(selectedPRs, 4, async (pr: any) => {
    try {
      const number = pr.number;
      const details: any = await getPullRequest(owner, repo, number);

      const hasFiles = (details?.changed_files ?? 1) > 0;
      const hasDiscussionComments = (details?.comments ?? 0) > 0;
      const hasReviewComments = (details?.review_comments ?? 0) > 0;

      const [
        files,
        prCommits,
        reviews,
        reviewComments,
        discussionComments,
      ] = await Promise.all([
        hasFiles ? getPRFiles(owner, repo, number, 1) : Promise.resolve(emptyPage()),

        includePRCommits
          ? getPRCommits(owner, repo, number, 1)
          : Promise.resolve(emptyPage()),

        includeCodeReviews
          ? getPRReviews(owner, repo, number, 1)
          : Promise.resolve(emptyPage()),

        includeCodeReviews && hasReviewComments
          ? getPRReviewComments(owner, repo, number, 1)
          : Promise.resolve(emptyPage()),

        hasDiscussionComments
          ? getPRDiscussionComments(owner, repo, number, 1)
          : Promise.resolve(emptyPage()),
      ]);

      return {
        number,
        details,
        files,
        commits: prCommits,
        reviews,
        reviewComments,
        discussionComments,
      };
    } catch (error) {
      return {
        number: pr.number,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  if (pullRequests.truncated || commits.truncated || issues.truncated) {
    warnings.push("One or more repository listings are truncated.");
  }

  if (pullRequests.items.length > selectedPRs.length) {
    warnings.push("Not all pull requests have been enriched with details.");
  }

  const rawCollection = {
    repository: repositoryInfo,
    dateRange: { since, until },

    pullRequests: {
      total: pullRequests.items.length,
      items: pullRequests.items,
      details: pullRequestDetails,
      pagination: {
        pagesFetched: pullRequests.pagesFetched,
        truncated: pullRequests.truncated,
      },
    },

    commits: {
      total: commits.items.length,
      items: commits.items,
      pagination: {
        pagesFetched: commits.pagesFetched,
        truncated: commits.truncated,
      },
    },

    issues: {
      total: issues.items.length,
      items: issues.items,
      pagination: {
        pagesFetched: issues.pagesFetched,
        truncated: issues.truncated,
      },
    },

    releases: {
      total: releases.length,
      items: releases,
      pagination: {
        pagesFetched: releasesResult.result.pagesFetched,
        truncated: releasesResult.result.truncated,
      },
    },

    collection: {
      collectedAt: new Date().toISOString(),
      warnings,
    },
  };

  return normalizeGitHubCollection(rawCollection);
}
