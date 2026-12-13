import type {
  EvidenceActor,
  EvidenceLifecycle,
  EvidenceTimestamps,
} from "./types";

export type DataObject = Record<string, unknown>;

export function asObject(value: unknown): DataObject {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return value as DataObject;
  }

  return {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function asNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

export function normalizeActor(
  value: unknown,
  fallbackName?: string | null
): EvidenceActor | null {
  const user = asObject(value);

  const login = asString(user.login);
  const name = asString(user.name) ?? fallbackName ?? null;

  if (!login && !name && !user.id) {
    return null;
  }

  return {
    id: user.id != null ? String(user.id) : null,
    name,
    username: login,
    avatarUrl: asString(user.avatar_url),
    url: asString(user.html_url),
  };
}

export function normalizeLabels(value: unknown): string[] {
  return asArray(value)
    .map((item) => asString(asObject(item).name))
    .filter((name): name is string => name !== null);
}

export function emptyTimestamps(): EvidenceTimestamps {
  return {
    createdAt: null,
    updatedAt: null,
    closedAt: null,
    mergedAt: null,
    authoredAt: null,
    committedAt: null,
    publishedAt: null,
  };
}

export function unknownLifecycle(): EvidenceLifecycle {
  return {
    isMerged: null,
    deploymentStatus: "unknown",
    customerAvailability: "unknown",
    rollbackStatus: "unknown",
    customerFacing: "unknown",
  };
}

export function limitText(
  value: string | null,
  maxChars: number
): string | null {
  if (!value) return null;

  if (value.length <= maxChars) return value;

  return value.slice(0, maxChars) + "\n...[truncated]";
}
