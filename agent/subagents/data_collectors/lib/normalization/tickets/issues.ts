import type {
  EvidenceRecord,
} from "../types";

import {
  asArray,
  asObject,
  asNumber,
  asString,
  emptyTimestamps,
  unknownLifecycle,
} from "../utils";

import { adfToText } from "../../jira/adf";

function normalizeJiraActor(value: unknown) {
  const user = asObject(value);

  const id =
    asString(user.accountId) ??
    asString(user.key) ??
    asString(user.name);

  const name =
    asString(user.displayName);

  if (!id && !name) return null;

  return {
    id: id ?? null,
    name: name ?? null,
    username: asString(user.name),
    avatarUrl: asString(asObject(user.avatarUrls)["48x48"]),
    url: asString(user.self),
  };
}

function normalizeComments(value: unknown) {
  const comments = asObject(value);

  return {
    total: asNumber(comments.total) ?? 0,

    pagesFetched: asNumber(comments.pagesFetched) ?? 0,

    truncated: comments.truncated === true,

    items: asArray(comments.items).map((item) => {
      const comment = asObject(item);

      return {
        id: asString(comment.id),
        author: normalizeJiraActor(comment.author),

        body:
          asString(comment.bodyText) ??
          adfToText(comment.body),

        createdAt: asString(comment.created),
        updatedAt: asString(comment.updated),

        visibility: comment.visibility ?? null,
      };
    }),
  };
}

function normalizeChangelog(value: unknown) {
  const changelog = asObject(value);

  return {
    total: asNumber(changelog.total) ?? 0,

    pagesFetched: asNumber(changelog.pagesFetched) ?? 0,

    truncated: changelog.truncated === true,

    items: asArray(changelog.items).map((item) => {
      const history = asObject(item);

      return {
        id: asString(history.id),
        author: normalizeJiraActor(history.author),
        createdAt: asString(history.created),

        changes: asArray(history.items).map((change) => {
          const field = asObject(change);

          return {
            field: asString(field.field),
            fieldId: asString(field.fieldId),

            from: asString(field.from),
            fromString: asString(field.fromString),

            to: asString(field.to),
            toString: asString(field.toString),
          };
        }),
      };
    }),
  };
}

export function normalizeJiraCollection(
  input: unknown
): EvidenceRecord[] {
  const data = asObject(input);

  const project = asObject(data.project);

  const projectKey =
    asString(project.key) ?? "unknown";

  const search = asObject(data.search);

  const enrichedTickets = asObject(data.enrichedTickets);

  const collectedAt =
    asString(asObject(data.collection).collectedAt) ??
    new Date().toISOString();

  // Match enriched tickets against the original search results.
  const enrichmentMap = new Map<string, Record<string, unknown>>();

  for (const value of asArray(enrichedTickets.items)) {
    const enriched = asObject(value);

    const key = asString(enriched.key);

    if (key) enrichmentMap.set(key, enriched);
  }

  // Normalize ALL search results, not just enriched tickets.
  return asArray(search.items).map((value) => {
    const searchIssue = asObject(value);

    const key = asString(searchIssue.key) ?? "unknown";

    const enrichment = enrichmentMap.get(key) ?? {};

    const issue =
      Object.keys(asObject(enrichment.issue)).length > 0
        ? asObject(enrichment.issue)
        : searchIssue;

    const fields = asObject(issue.fields);

    const timestamps = emptyTimestamps();

    timestamps.createdAt = asString(fields.created);
    timestamps.updatedAt = asString(fields.updated);
    timestamps.closedAt = asString(fields.resolutiondate);

    const status = asObject(fields.status);
    const issueType = asObject(fields.issuetype);
    const priority = asObject(fields.priority);

    const description =
      asString(enrichment.descriptionText) ??
      adfToText(fields.description);

    const errors = asArray(enrichment.errors)
      .filter((error): error is string =>
        typeof error === "string"
      );

    const comments = normalizeComments(enrichment.comments);

    const changelog = normalizeChangelog(enrichment.changelog);

    return {
      id: `jira:${projectKey}:ticket:${key}`,

      source: "ticket_tracker",
      kind: "ticket",

      scope: {
        type: "project",
        id: projectKey,
        name: projectKey,
      },

      externalId: key,

      title: asString(fields.summary) ?? "",

      description,

      url:
        asString(enrichment.url) ??
        asString(issue.self),

      author: normalizeJiraActor(fields.reporter),

      providerStatus: asString(status.name),

      labels: asArray(fields.labels)
        .filter((label): label is string =>
          typeof label === "string"
        ),

      timestamps,

      lifecycle: unknownLifecycle(),

      content: {
        issueType: asString(issueType.name),

        status: {
          name: asString(status.name),
          category: asString(asObject(status.statusCategory).name),
        },

        priority: asString(priority.name),

        assignee: normalizeJiraActor(fields.assignee),
        reporter: normalizeJiraActor(fields.reporter),
        creator: normalizeJiraActor(fields.creator),

        components: asArray(fields.components),
        fixVersions: asArray(fields.fixVersions),
        affectedVersions: asArray(fields.versions),

        dueDate: asString(fields.duedate),

        environmentText: adfToText(fields.environment),

        parent: fields.parent ?? null,

        issueLinks: asArray(fields.issuelinks),

        subtasks: asArray(fields.subtasks),

        attachments: asArray(fields.attachment),

        comments,
        changelog,

        enrichmentAvailable:
          Object.keys(enrichment).length > 0,

        enrichmentErrors: errors,
      },

      provenance: {
        provider: "jira",
        apiUrl: asString(issue.self),
        collectedAt,
      },
    };
  });
}