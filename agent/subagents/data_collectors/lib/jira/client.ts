import { Buffer } from "node:buffer";

const API_VERSION = "3";

function getJiraConfig() {
  const baseUrl = process.env.JIRA_BASE_URL?.replace(/\/+$/, "");
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;

  if (!baseUrl || !email || !token) {
    throw new Error(
      "JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN must be configured."
    );
  }

  const parsed = new URL(baseUrl);

  if (parsed.protocol !== "https:") {
    throw new Error("Jira Cloud must use an HTTPS URL.");
  }

  return {
    baseUrl,
    authorization:
      "Basic " +
      Buffer.from(`${email}:${token}`).toString("base64"),
  };
}

export async function jiraGet<T>(
  path: string,
  params: Record<string, string> = {}
): Promise<T> {
  const { baseUrl, authorization } = getJiraConfig();

  const url = new URL(
    `${baseUrl}/rest/api/${API_VERSION}/${path.replace(/^\/+/, "")}`
  );

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: authorization,
      Accept: "application/json",
    },
    signal:AbortSignal.timeout(20_000)
  });

  if (response.status === 429) {
    throw new Error(
      `Jira rate limit reached. Retry after ${
        response.headers.get("Retry-After") ?? "an unspecified interval"
      }.`
    );
  }

  if (!response.ok) {
    const error = await response.text();

    throw new Error(
      `Jira API ${response.status}: ${error.slice(0, 400)}`
    );
  }

  return response.json() as Promise<T>;
}

export function getJiraBrowseUrl(issueKey: string): string {
  const { baseUrl } = getJiraConfig();

  return `${baseUrl}/browse/${encodeURIComponent(issueKey)}`;
}