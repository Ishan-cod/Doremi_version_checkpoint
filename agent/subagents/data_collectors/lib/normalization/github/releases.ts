import type { EvidenceRecord } from "../types";
import {
  asObject,
  asString,
  emptyTimestamps,
  normalizeActor,
  unknownLifecycle,
} from "../utils";

export function normalizeReleases(
  repository: string,
  items: unknown[],
  collectedAt: string,
  warnings: string[] = [],
): EvidenceRecord[] {
  const records: EvidenceRecord[] = [];
  for (const [index, value] of items.entries()) {
    const release = asObject(value);
    const tagName = asString(release.tag_name)?.trim();
    const publishedAt = asString(release.published_at);
    const id = release.id != null ? String(release.id) : tagName;

    if (
      !id ||
      !tagName ||
      !publishedAt?.trim() ||
      !Number.isFinite(Date.parse(publishedAt)) ||
      release.draft !== false
    ) {
      warnings.push(
        `Skipped malformed or draft GitHub release (${tagName || `item ${index + 1}`}).`
      );
      continue;
    }

    const timestamps = emptyTimestamps();
    timestamps.createdAt = asString(release.created_at);
    timestamps.publishedAt = publishedAt;

    const lifecycle = {
      ...unknownLifecycle(),
      deploymentStatus: "deployed" as const,
      ...(release.prerelease === true
        ? { customerAvailability: "limited_users" as const }
        : {}),
    };

    records.push({
      id: `github:${repository}:release:${id}`,
      source: "github",
      kind: "release",
      scope: {
        type: "repository",
        id: repository,
        name: repository,
      },
      repository,
      externalId: tagName,
      title: asString(release.name) ?? tagName,
      description: asString(release.body),
      url: asString(release.html_url),
      author: normalizeActor(release.author),
      providerStatus: "published",
      labels: [],
      timestamps,
      lifecycle,
      content: {
        tagName,
        publishedAt,
        draft: false,
        prerelease: release.prerelease === true,
        releaseEvidence: `Published GitHub ${release.prerelease === true ? "pre-release" : "release"} ${tagName} on ${publishedAt}.`,
      },
      provenance: {
        provider: "github",
        apiUrl: `https://api.github.com/repos/${repository}/releases/${id}`,
        collectedAt,
      },
    });
  }
  return records;
}
