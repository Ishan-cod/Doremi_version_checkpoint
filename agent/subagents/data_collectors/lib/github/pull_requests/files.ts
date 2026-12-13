import { githubPaginate, repoPath } from "../client";

export async function getPRFiles(
  owner: string,
  repo: string,
  number: number,
  maxPages = 1
) {
  const result = await githubPaginate<any>(
    `${repoPath(owner, repo)}/pulls/${number}/files`,
    {},
    {
      maxPages: Math.min(maxPages, 1),
      perPage: 30,
    }
  );

  return {
    ...result,
    items: result.items.map(({ patch: _patch, ...file }) => file),
  };
}