import { jiraGet } from "../client";

export interface JiraComment {
  id: string;
  author: Record<string, unknown>;
  body: unknown;
  created: string;
  updated: string;
  visibility?: Record<string, unknown>;
  updateAuthor?: Record<string, unknown>;
}

interface JiraCommentPage {
  startAt: number;
  maxResults: number;
  total: number;
  comments: JiraComment[];
}

export async function getIssueComments(
  issueKey: string,
  maxPages = 5
) {
  const items: JiraComment[] = [];

  let startAt = 0;
  let pagesFetched = 0;
  let total = 0;
  let truncated = false;

  for (let page = 1; page <= maxPages; page++) {
    const response = await jiraGet<JiraCommentPage>(
      `issue/${encodeURIComponent(issueKey)}/comment`,
      {
        startAt: String(startAt),
        maxResults: "100",
        orderBy: "created",
      }
    );

    if (!Array.isArray(response.comments)) {
      throw new Error(
        `Invalid comments response for ${issueKey}`
      );
    }

    items.push(...response.comments);

    total = response.total;
    pagesFetched = page;

    startAt = response.startAt + response.comments.length;

    if (startAt >= total || response.comments.length === 0) {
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