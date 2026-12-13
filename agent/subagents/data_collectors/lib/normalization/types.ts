export type EvidenceSource =
    | "github"
    | "slack"
    | "ticket_tracker";

export type EvidenceKind =
    | "release"
    | "pull_request"
    | "commit"
    | "issue"
    | "message"
    | "ticket";

export interface EvidenceActor {
    id: string | null;
    name: string | null;
    username: string | null;
    avatarUrl: string | null;
    url: string | null;
}

export interface EvidenceTimestamps {
    createdAt: string | null;
    updatedAt: string | null;
    closedAt: string | null;
    mergedAt: string | null;
    authoredAt: string | null;
    committedAt: string | null;
    publishedAt?: string | null;
}

export interface EvidenceLifecycle {
    isMerged: boolean | null;
    deploymentStatus: "unknown" | "deployed" | "not_deployed";
    customerAvailability:
    | "unknown"
    | "all_users"
    | "limited_users"
    | "internal_only";
    rollbackStatus: "unknown" | "rolled_back" | "not_rolled_back";
    customerFacing: "unknown" | "yes" | "no";
}

export interface EvidenceRecord {
  id: string;

  source: EvidenceSource;
  kind: EvidenceKind;

  scope: EvidenceScope;

  // Retained for backward compatibility with GitHub records.
  repository?: string;

  externalId: string;

  title: string;
  description: string | null;

  url: string | null;

  author: EvidenceActor | null;

  providerStatus: string | null;

  labels: string[];

  timestamps: EvidenceTimestamps;

  lifecycle: EvidenceLifecycle;

  content: Record<string, unknown>;

  provenance: {
    provider: string;
    apiUrl: string | null;
    collectedAt: string;
  };

  raw?: unknown;
}

export interface NormalizedEvidenceBundle {
    schemaVersion: "1.0.0";

    repository: {
        fullName: string;
        url: string | null;
        metadata: unknown;
    };

    dateRange: {
        since: string;
        until: string;
    };

    records: EvidenceRecord[];

    statistics: {
        total: number;
        pullRequests: number;
        commits: number;
        issues: number;
        releases: number;
    };

    collection: {
        collectedAt: string;
        complete: boolean;
        warnings: string[];
    };
}

export interface EvidenceScope {
  type: "repository" | "channel" | "project";
  id: string;
  name: string;
}

export type CollectionStatus =
  | "success"
  | "partial"
  | "failed"
  | "skipped";

export interface ReleaseEvidenceBundle {
  schemaVersion: "1.0.0";

  dateRange: {
    since: string;
    until: string;
  };

  records: EvidenceRecord[];

  sources: {
    github: {
      status: CollectionStatus;
      recordCount: number;
      warnings: string[];
    };

    slack: {
      status: CollectionStatus;
      recordCount: number;
      warnings: string[];
    };

    jira: {
      status: CollectionStatus;
      recordCount: number;
      warnings: string[];
    };
  };

  statistics: {
    total: number;

    bySource: {
      github: number;
      slack: number;
      ticket_tracker: number;
    };

    byKind: Record<EvidenceKind, number>;
  };

  collection: {
    collectedAt: string;
    complete: boolean;
    warnings: string[];
  };
}
