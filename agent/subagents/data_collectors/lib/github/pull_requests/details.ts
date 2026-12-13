import {
  githubGet,
  repoPath,
} from "../client";

export async function getPullRequest(
  owner: string,
  repo: string,
  number: number
) {
  return githubGet(
    `${repoPath(owner, repo)}/pulls/${number}`
  );
}