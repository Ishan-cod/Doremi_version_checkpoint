import {
  jiraGet,
  getJiraBrowseUrl,
} from "../client";

import {
  searchIssues,
  type JiraIssue,
} from "./search";

import {
  getIssueDetails,
} from "./details";

import {
  getIssueComments,
} from "./comments";

import {
  getIssueChangelog,
} from "./changelog";

import { adfToText } from "../adf";

async function capture<T>(
  task: () => Promise<T>
): Promise<{
  data: T | null;
  error: string | null;
}> {
  try {
    return {
      data: await task(),
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : String(error),
    };
  }
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      async () => {
        while (true) {
          const index = nextIndex++;

          if (index >= items.length) return;

          results[index] = await mapper(items[index]);
        }
      }
    )
  );

  return results;
}

async function collectIssueDetails(
  issue: JiraIssue,
  maxPages: number
) {
  const key = issue.key;

  const [details, comments, changelog] = await Promise.all([
    capture(() => getIssueDetails(key)),

    capture(() => getIssueComments(key, maxPages)),

    capture(() => getIssueChangelog(key, maxPages)),
  ]);

  const errors = [
    details.error,
    comments.error,
    changelog.error,
  ].filter((error): error is string => error !== null);

  const issueData = details.data ?? issue;
  const fields = issueData.fields ?? {};

  const commentItems = comments.data?.items ?? [];

  return {
    key,

    url: getJiraBrowseUrl(key),

    issue: issueData,

    // Convenient readable representation of Jira's ADF.
    descriptionText: adfToText(fields.description),

    comments: {
      ...comments.data,
      items: commentItems.map((comment) => ({
        ...comment,
        bodyText: adfToText(comment.body),
      })),
    },

    changelog: changelog.data,

    errors,

    pagination: {
      commentsTruncated:
        comments.data?.truncated ?? false,

      changelogTruncated:
        changelog.data?.truncated ?? false,
    },
  };
}

export async function collectJiraProject({
  projectKey,
  since,
  until,
  maxPages = 5,
  maxDetailedIssues = 10,
}: {
  projectKey: string;
  since: string;
  until: string;
  maxPages?: number;
  maxDetailedIssues?: number;
}) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(projectKey)) {
    throw new Error("Invalid Jira project key.");
  }

  // 1. Search project tickets.
  const search = await searchIssues({
    projectKey,
    since,
    until,
    maxPages,
  });

  // 2. Limit expensive detail collection.
  const selectedIssues = search.items.slice(
    0,
    maxDetailedIssues
  );

  // 3. Enrich selected tickets with controlled concurrency.
  const details = await mapLimit(
    selectedIssues,
    3,
    (issue) => collectIssueDetails(issue, maxPages)
  );

  // 4. Collect warnings.
  const warnings: string[] = [];

  if (search.truncated) {
    warnings.push(
      "Jira search reached the pagination limit."
    );
  }

  if (search.items.length > selectedIssues.length) {
    warnings.push(
      `Only ${selectedIssues.length} of ${search.items.length} tickets were enriched.`
    );
  }

  for (const result of details) {
    if (result.errors.length > 0) {
      warnings.push(
        `${result.key}: ${result.errors.join("; ")}`
      );
    }

    if (
      result.pagination.commentsTruncated ||
      result.pagination.changelogTruncated
    ) {
      warnings.push(
        `${result.key}: comments or changelog reached the pagination limit.`
      );
    }
  }

  return {
    source: "jira",

    project: {
      key: projectKey,
    },

    dateRange: {
      since,
      until,
    },

    search: {
      jql: search.jql,
      total: search.items.length,
      pagesFetched: search.pagesFetched,
      truncated: search.truncated,

      // Original Jira search results.
      items: search.items,
    },

    enrichedTickets: {
      total: details.length,
      items: details,
    },

    collection: {
      collectedAt: new Date().toISOString(),

      complete: warnings.length === 0,

      warnings,
    },
  };
}