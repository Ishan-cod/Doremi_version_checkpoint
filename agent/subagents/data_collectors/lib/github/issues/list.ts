// issues/list.ts
import { githubPaginate, repoPath } from "../client";

export async function listIssues(
  owner: string,
  repo: string,
  since: string,
  maxPages: number,
  until?: string
) {
  const start = Date.parse(since);
  const end = until ? Date.parse(until) : Number.POSITIVE_INFINITY;

  const result = await githubPaginate<any>(
    `${repoPath(owner, repo)}/issues`,
    {
      state: "all",
      since,
      sort: "updated",
      direction: "desc",
    },
    {
      maxPages,
      perPage: 50,
    }
  );

  // Exclude PRs (returned by /issues) and enforce the date window.
  const items = result.items.filter((issue) => {
    if (issue.pull_request) return false;
    const updated = Date.parse(issue.updated_at ?? issue.created_at ?? "");
    return Number.isFinite(updated) && updated >= start && updated <= end;
  });

  return {
    ...result,
    items,
  };
}