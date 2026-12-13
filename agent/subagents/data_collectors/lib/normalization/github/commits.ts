import type { EvidenceRecord } from "../types";

import {
  asArray,
  asObject,
  asString,
  normalizeActor,
  emptyTimestamps,
  unknownLifecycle,
} from "../utils";

export function normalizeCommits(
  repository: string,
  items: unknown[],
  collectedAt: string
): EvidenceRecord[] {
  return items.map((value) => {
    const item = asObject(value);
    const commit = asObject(item.commit);

    const author = asObject(commit.author);
    const committer = asObject(commit.committer);

    const sha = asString(item.sha);

    if (!sha) {
      throw new Error("GitHub commit is missing its SHA.");
    }

    const message = asString(commit.message) ?? "";

    const timestamps = emptyTimestamps();

    timestamps.authoredAt = asString(author.date);
    timestamps.committedAt = asString(committer.date);

    timestamps.createdAt =
      timestamps.authoredAt ?? timestamps.committedAt;

    const parents = asArray(item.parents).map((parent) => {
      const p = asObject(parent);

      return {
        sha: asString(p.sha),
        url: asString(p.html_url) ?? asString(p.url),
      };
    });

    return {
      id: `github:${repository}:commit:${sha}`,

      source: "github",
      kind: "commit",

      scope: {
        type: "repository",
        id: repository,
        name: repository,
      },

      repository,
      externalId: sha,

      title: message.split("\n")[0],
      description: message,

      url: asString(item.html_url),

      author: normalizeActor(
        item.author,
        asString(author.name)
      ),

      providerStatus: null,
      labels: [],

      timestamps,

      lifecycle: unknownLifecycle(),

      content: {
        sha,
        message,

        gitAuthor: {
          name: asString(author.name),
          email: asString(author.email),
        },

        gitCommitter: {
          name: asString(committer.name),
          email: asString(committer.email),
        },

        parents,

        verification: asObject(commit.verification),
      },

      provenance: {
        provider: "github",
        apiUrl: `https://api.github.com/repos/${repository}/commits/${sha}`,
        collectedAt,
      },
    };
  });
}