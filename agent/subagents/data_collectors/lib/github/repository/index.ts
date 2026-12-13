import { githubGet, repoPath } from "../client";

export async function getRepository(
  owner: string,
  repo: string
) {
  return githubGet(
    repoPath(owner, repo)
  );
}