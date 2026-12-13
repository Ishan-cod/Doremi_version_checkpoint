import {
  githubPaginate,
  repoPath,
} from "../client";

export async function getPRCommits(
  owner: string,
  repo: string,
  number: number,
  maxPages: number
) {
  return githubPaginate(
    `${repoPath(owner, repo)}/pulls/${number}/commits`,
    {},
    maxPages
  );
}