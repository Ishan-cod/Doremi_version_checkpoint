import {
  githubPaginate,
  repoPath,
} from "../client";

export async function getPRReviewComments(
  owner: string,
  repo: string,
  number: number,
  maxPages: number
) {
  return githubPaginate(
    `${repoPath(owner, repo)}/pulls/${number}/comments`,
    {},
    maxPages
  );
}