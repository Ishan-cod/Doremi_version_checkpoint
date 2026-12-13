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

export function normalizeIssues(
  repository: string,
  items: unknown[],
  collectedAt: string
): EvidenceRecord[] {
  return items.map((value) => {
    const issue = asObject(value);

    const number = asNumber(issue.number);

    if (number === null) {
      throw new Error("GitHub issue is missing its issue number.");
    }

    const timestamps = emptyTimestamps();

    timestamps.createdAt = asString(issue.created_at);
    timestamps.updatedAt = asString(issue.updated_at);
    timestamps.closedAt = asString(issue.closed_at);

    const milestone = asObject(issue.milestone);

    const assignees = asArray(issue.assignees)
      .map((user) => normalizeActor(user))
      .filter((actor) => actor !== null);

    return {
      id: `github:${repository}:issue:${number}`,

      source: "github",
      kind: "issue",

      scope: {
        type: "repository",
        id: repository,
        name: repository,
      },

      repository,
      externalId: `${repository}#${number}`,

      title: asString(issue.title) ?? "",
      description: asString(issue.body),

      url: asString(issue.html_url),

      author: normalizeActor(issue.user),

      providerStatus: asString(issue.state),

      labels: normalizeLabels(issue.labels),

      timestamps,

      lifecycle: unknownLifecycle(),

      content: {
        number,

        commentsCount: asNumber(issue.comments),

        assignees,

        milestone: milestone.title
          ? {
              title: asString(milestone.title),
              state: asString(milestone.state),
              number: asNumber(milestone.number),
            }
          : null,

        stateReason: asString(issue.state_reason),

        locked: issue.locked === true,
      },

      provenance: {
        provider: "github",
        apiUrl: `https://api.github.com/repos/${repository}/issues/${number}`,
        collectedAt,
      },
    };
  });
}