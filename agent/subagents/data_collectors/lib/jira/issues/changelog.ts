import { jiraGet } from "../client";

export interface JiraChangelog {
  id: string;
  author: Record<string, unknown>;
  created: string;

  items: Array<{
    field: string;
    fieldtype: string;
    fieldId: string;
    from: string | null;
    fromString: string | null;
    to: string | null;
    toString: string | null;
  }>;
}

interface JiraChangelogPage {
  startAt: number;
  maxResults: number;
  total: number;
  isLast: boolean;
  values: JiraChangelog[];
}

export async function getIssueChangelog(
  issueKey: string,
  maxPages = 5
) {
  const items: JiraChangelog[] = [];

  let startAt = 0;
  let pagesFetched = 0;
  let total = 0;
  let truncated = false;

  for (let page = 1; page <= maxPages; page++) {
    const response = await jiraGet<JiraChangelogPage>(
      `issue/${encodeURIComponent(issueKey)}/changelog`,
      {
        startAt: String(startAt),
        maxResults: "100",
      }
    );

    if (!Array.isArray(response.values)) {
      throw new Error(
        `Invalid changelog response for ${issueKey}`
      );
    }

    items.push(...response.values);

    total = response.total;
    pagesFetched = page;

    startAt = response.startAt + response.values.length;

    if (response.isLast || startAt >= total) {
      break;
    }

    truncated = true;
  }

  return {
    items,
    total,
    pagesFetched,
    truncated,
  };
}