import { githubPaginate, repoPath } from "../client";

export async function listReleases(owner: string, repo: string) {
  return githubPaginate(
    `${repoPath(owner, repo)}/releases`,
    {},
    { maxPages: 1, perPage: 10 }
  );
}
