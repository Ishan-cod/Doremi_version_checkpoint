import { githubPaginate, repoPath } from "../client";

export async function listPullRequests(
  owner: string,
  repo: string,
  since: string,
  until: string,
  maxPages: number
) {
  const start = Date.parse(since);
  const end = Date.parse(until);

  const result = await githubPaginate<any>(
    `${repoPath(owner, repo)}/pulls`,
    {
      state: "all",
      sort: "updated",
      direction: "desc",
    },
    {
      maxPages,
      perPage: 50,
      shouldStop: (pageItems) => {
        if (pageItems.length === 0) return true;
        const last = pageItems[pageItems.length - 1];
        return Boolean(
          last?.updated_at && Date.parse(last.updated_at) < start
        );
      },
    }
  );

  const items = result.items.filter((pr) =>
    [pr.created_at, pr.updated_at, pr.closed_at, pr.merged_at].some((date) => {
      if (!date) return false;
      const time = Date.parse(date);
      return time >= start && time <= end;
    })
  );

  return {
    ...result,
    items,
  };
}