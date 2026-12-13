import {
  githubPaginate,
  repoPath,
} from "../client";

export async function getPRReviews(
  owner: string,
  repo: string,
  number: number,
  maxPages: number
) {
  return githubPaginate(
    `${repoPath(owner, repo)}/pulls/${number}/reviews`,
    {},
    maxPages
  );
}