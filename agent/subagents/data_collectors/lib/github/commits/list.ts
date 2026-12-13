// commits/list.ts
import { githubPaginate, repoPath } from "../client";

export async function listCommits(
  owner: string,
  repo: string,
  since: string,
  until: string,
  maxPages: number
) {
  return githubPaginate(
    `${repoPath(owner, repo)}/commits`,
    {
      since,
      until,
    },
    {
      maxPages,
      perPage: 50,
    }
  );
}