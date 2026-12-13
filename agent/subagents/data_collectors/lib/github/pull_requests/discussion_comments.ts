import {
  githubPaginate,
  repoPath,
} from "../client";

export async function getPRDiscussionComments(
  owner: string,
  repo: string,
  number: number,
  maxPages: number
) {
  return githubPaginate(
    `${repoPath(owner, repo)}/issues/${number}/comments`,
    {},
    maxPages
  );
}