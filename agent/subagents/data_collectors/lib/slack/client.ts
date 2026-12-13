const SLACK_API = "https://slack.com/api";

export interface SlackPageResult<T> {
  items: T[];
  pagesFetched: number;
  truncated: boolean;
}

interface SlackResponse {
  ok: boolean;
  error?: string;

  needed?: string;
  provided?: string;

  response_metadata?: {
    next_cursor?: string;
  };

  [key: string]: unknown;
}

export async function slackRequest<T extends SlackResponse>(
  method: string,
  params: Record<string, string>
): Promise<T> {
  const token = process.env.SLACK_BOT_TOKEN;

  if (!token) {
    throw new Error("SLACK_BOT_TOKEN is not configured.");
  }

  const body = new URLSearchParams(params);

  const response = await fetch(`${SLACK_API}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(20_000)
  });

  if (response.status === 429) {
    const retryAfter = response.headers.get("Retry-After");

    throw new Error(
      `Slack rate limit reached. Retry after ${retryAfter ?? "unknown"} seconds.`
    );
  }

  if (!response.ok) {
    throw new Error(`Slack HTTP error: ${response.status}`);
  }

  const data = await response.json() as T;

  if (!data.ok) {
    throw new Error(
      [
        `Method: ${method}`,
        `Error: ${data.error ?? "Unknown error"}`,
        `Needed scopes: ${data.needed ?? "Not provided"}`,
        `Provided scopes: ${data.provided ?? "Not provided"}`,
      ].join("\n")
    );
  }

  return data;
}

export async function slackPaginate<T>(
  method: string,
  params: Record<string, string>,
  collectionKey: string,
  maxPages = 5,
  pageSize = 15
): Promise<SlackPageResult<T>> {
  const items: T[] = [];

  let cursor: string | undefined;
  let pagesFetched = 0;
  let truncated = false;

  for (let page = 1; page <= maxPages; page++) {
    const response = await slackRequest<SlackResponse>(
      method,
      {
        ...params,
        limit: String(pageSize),
        ...(cursor ? { cursor } : {}),
      }
    );

    const pageItems = response[collectionKey];

    if (!Array.isArray(pageItems)) {
      throw new Error(
        `Expected ${collectionKey} in Slack ${method} response.`
      );
    }

    items.push(...pageItems as T[]);
    pagesFetched = page;

    cursor = response.response_metadata?.next_cursor || undefined;

    truncated = Boolean(cursor);

    if (!cursor) {
      break;
    }
  }

  return {
    items,
    pagesFetched,
    truncated,
  };
}