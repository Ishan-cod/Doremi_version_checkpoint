const BASE_URL = "https://api.github.com";
const DEFAULT_TIMEOUT_MS = 10_000;

export interface PageResult<T> {
  items: T[];
  pagesFetched: number;
  truncated: boolean;
}

export interface PaginateOptions<T> {
  maxPages?: number;
  perPage?: number;
  shouldStop?: (pageItems: T[]) => boolean;
}

export function emptyPage<T = never>(): PageResult<T> {
  return {
    items: [],
    pagesFetched: 0,
    truncated: false,
  };
}

export function repoPath(owner: string, repo: string) {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

async function request<T>(
  url: URL,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{
  data: T;
  hasNext: boolean;
}> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "eve-release-notes-agent",
  };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(
      `GitHub API ${response.status}: ${message.slice(0, 300)}`
    );
  }

  const data = (await response.json()) as T;
  const link = response.headers.get("link") ?? "";

  return {
    data,
    hasNext: /<[^>]+>;\s*rel="next"/.test(link),
  };
}

export async function githubGet<T>(
  path: string,
  params: Record<string, string> = {}
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const result = await request<T>(url);
  return result.data;
}

export async function githubPaginate<T>(
  path: string,
  params: Record<string, string> = {},
  options: number | PaginateOptions<T> = 2
): Promise<PageResult<T>> {
  const {
    maxPages = 2,
    perPage = 50,
    shouldStop,
  } = typeof options === "number" ? { maxPages: options } : options;

  const items: T[] = [];
  let pagesFetched = 0;
  let truncated = false;

  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(`${BASE_URL}${path}`);

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    url.searchParams.set("per_page", String(perPage));
    url.searchParams.set("page", String(page));

    const result = await request<T[]>(url);

    if (!Array.isArray(result.data)) {
      throw new Error(`Invalid array response: ${path}`);
    }

    items.push(...result.data);
    pagesFetched = page;

    // Early exit when caller knows remaining pages are out of range
    if (shouldStop?.(result.data)) {
      truncated = false;
      break;
    }

    const reachedEnd = !result.hasNext || result.data.length < perPage;
    if (reachedEnd) {
      truncated = false;
      break;
    }

    truncated = page === maxPages;
  }

  return {
    items,
    pagesFetched,
    truncated,
  };
}