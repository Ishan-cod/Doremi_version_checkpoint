import type { EvidenceRecord } from "../types";

import {
  asArray,
  asObject,
  asNumber,
  asString,
  normalizeActor,
  normalizeLabels,
  emptyTimestamps,
  unknownLifecycle,
} from "../utils";

interface NormalizePRInput {
  repository: string;
  items: unknown[];
  details: unknown[];
  collectedAt: string;
}



function pageItems(value: unknown): unknown[] {
  return asArray(asObject(value).items);
}

function normalizeFile(value: unknown) {
  const file = asObject(value);

  return {
    filename: asString(file.filename),
    status: asString(file.status),
    additions: asNumber(file.additions),
    deletions: asNumber(file.deletions),
    changes: asNumber(file.changes),
    patch: (asString(file.patch) ?? "").slice(0, 2500),
    blobUrl: asString(file.blob_url),
  };
}

function normalizePRCommit(value: unknown) {
  const item = asObject(value);
  const commit = asObject(item.commit);
  const author = asObject(commit.author);

  return {
    sha: asString(item.sha),
    message: asString(commit.message),
    author: normalizeActor(item.author, asString(author.name)),
    authoredAt: asString(author.date),
    url: asString(item.html_url),
  };
}

function normalizeReview(value: unknown) {
  const review = asObject(value);

  return {
    id: review.id != null ? String(review.id) : null,
    author: normalizeActor(review.user),
    state: asString(review.state),
    body: asString(review.body),
    submittedAt: asString(review.submitted_at),
    commitId: asString(review.commit_id),
    url: asString(review.html_url),
  };
}

function normalizeComment(value: unknown) {
  const comment = asObject(value);

  return {
    id: comment.id != null ? String(comment.id) : null,
    author: normalizeActor(comment.user),
    body: asString(comment.body),
    path: asString(comment.path),
    line: asNumber(comment.line),
    originalLine: asNumber(comment.original_line),
    commitId: asString(comment.commit_id),
    createdAt: asString(comment.created_at),
    updatedAt: asString(comment.updated_at),
    url: asString(comment.html_url),
  };
}

export function normalizePullRequests({
  repository,
  items,
  details,
  collectedAt,
}: NormalizePRInput): EvidenceRecord[] {
  const detailMap = new Map<number, Record<string, unknown>>();

  for (const value of details) {
    const detail = asObject(value);
    const number = asNumber(detail.number);

    if (number !== null) {
      detailMap.set(number, detail);
    }
  }

  return items.map((value) => {
    const listing = asObject(value);
    const number = asNumber(listing.number) ?? 0;

    const enrichment = detailMap.get(number) ?? {};
    const detailsData = asObject(enrichment.details);

    const pr = {
      ...listing,
      ...detailsData,
    };

    const user = pr.user;
    const mergedAt = asString(pr.merged_at);

    const files = pageItems(enrichment.files);
    const commits = pageItems(enrichment.commits);
    const reviews = pageItems(enrichment.reviews);

    const reviewComments = pageItems(
      enrichment.reviewComments
    );

    const discussionComments = pageItems(
      enrichment.discussionComments
    );

    const timestamps = emptyTimestamps();

    timestamps.createdAt = asString(pr.created_at);
    timestamps.updatedAt = asString(pr.updated_at);
    timestamps.closedAt = asString(pr.closed_at);
    timestamps.mergedAt = mergedAt;

    const detailError = asString(enrichment.error);

    return {
      id: `github:${repository}:pull_request:${number}`,

      source: "github",
      kind: "pull_request",

      repository,
      externalId: `${repository}#${number}`,

      title: asString(pr.title) ?? "",
      description: asString(pr.body),

      url: asString(pr.html_url),

      author: normalizeActor(user),

      providerStatus: asString(pr.state),

      labels: normalizeLabels(pr.labels),

      timestamps,

      lifecycle: {
        ...unknownLifecycle(),
        isMerged:
          Object.prototype.hasOwnProperty.call(pr, "merged_at")
            ? mergedAt !== null
            : null,
      },

      content: {
        isDraft: pr.draft === true,

        head: {
          branch: asString(asObject(pr.head).ref),
          sha: asString(asObject(pr.head).sha),
        },

        base: {
          branch: asString(asObject(pr.base).ref),
          sha: asString(asObject(pr.base).sha),
        },

        additions: asNumber(pr.additions),
        deletions: asNumber(pr.deletions),
        changedFiles: asNumber(pr.changed_files),
        commitCount: asNumber(pr.commits),

        files: files.map(normalizeFile),
        commits: commits.map(normalizePRCommit),
        reviews: reviews.map(normalizeReview),

        reviewComments: reviewComments.map(normalizeComment),
        discussionComments: discussionComments.map(normalizeComment),

        requestedReviewers: asArray(pr.requested_reviewers)
          .map((reviewer) => normalizeActor(reviewer))
          .filter((actor) => actor !== null),

        enrichmentError: detailError,
      },

      provenance: {
        provider: "github",
        apiUrl: `https://api.github.com/repos/${repository}/pulls/${number}`,
        collectedAt,
      },
      scope: {
        type: "repository",
        id: repository,
        name: repository,
      },
    };
  });
}