import type {
  EvidenceRecord,
  EvidenceSource,
  EvidenceKind,
  CollectionStatus,
  ReleaseEvidenceBundle,
} from "./types";

import { asArray, asObject, asString } from "./utils";

import { normalizeGitHubCollection } from "./github";
import { normalizeSlackCollection } from "./slack/messages";
import { normalizeJiraCollection } from "./tickets/issues";

interface SourceSummary {
  status: CollectionStatus;
  recordCount: number;
  warnings: string[];
}

function getSourceWarnings(source: Record<string, unknown>) {
  const warnings = [
    ...asArray(source.warnings),
    ...asArray(asObject(
      asObject(source.data).collection
    ).warnings),
  ];

  return warnings.filter(
    (item): item is string => typeof item === "string"
  );
}

export function normalizeReleaseEvidence(
  input: unknown
): ReleaseEvidenceBundle {
  const root = asObject(input);
  const sourceData = asObject(root.sources);
  const dateRange = asObject(root.dateRange);

  const records: EvidenceRecord[] = [];

  const globalWarnings: string[] = [];

  const summaries: ReleaseEvidenceBundle["sources"] = {
    github: {
      status: "skipped",
      recordCount: 0,
      warnings: [],
    },

    slack: {
      status: "skipped",
      recordCount: 0,
      warnings: [],
    },

    jira: {
      status: "skipped",
      recordCount: 0,
      warnings: [],
    },
  };

  function processSource(
    name: "github" | "slack" | "jira",
    normalize: (data: unknown) => EvidenceRecord[]
  ) {
    const source = asObject(sourceData[name]);

    let status = (
      asString(source.status) ?? "skipped"
    ) as CollectionStatus;

    const warnings = getSourceWarnings(source);

    const error = asString(source.error);

    if (error) warnings.push(error);

    let sourceRecords: EvidenceRecord[] = [];

    const data = source.data;

    if (
      data !== undefined &&
      data !== null &&
      (status === "success" || status === "partial")
    ) {
      try {
        sourceRecords = normalize(data);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : String(error);

        warnings.push(
          `Normalization failed: ${message}`
        );

        // Keep the original source data in the outer
        // collection result; do not silently discard it.
        status = "partial";
      }
    }

    summaries[name] = {
      status,
      recordCount: sourceRecords.length,
      warnings: [...new Set(warnings)],
    };

    records.push(...sourceRecords);

    globalWarnings.push(
      ...summaries[name].warnings.map(
        (warning) => `${name}: ${warning}`
      )
    );
  }

  // GitHub may already have been normalized by its own collector.
  processSource("github", (data) => {
    const value = asObject(data);

    if (Array.isArray(value.records)) {
      return value.records as EvidenceRecord[];
    }

    return normalizeGitHubCollection(
      value
    ).records;
  });

  processSource(
    "slack",
    normalizeSlackCollection
  );

  processSource(
    "jira",
    normalizeJiraCollection
  );

  // Calculate statistics.
  const bySource: Record<EvidenceSource, number> = {
    github: 0,
    slack: 0,
    ticket_tracker: 0,
  };

  const byKind: Record<EvidenceKind, number> = {
    release: 0,
    pull_request: 0,
    commit: 0,
    issue: 0,
    message: 0,
    ticket: 0,
  };

  for (const record of records) {
    bySource[record.source]++;
    byKind[record.kind]++;
  }

  const requestedSources = Object.values(summaries)
    .filter((source) => source.status !== "skipped");

  const complete =
    requestedSources.length > 0 &&
    requestedSources.every(
      (source) => source.status === "success"
    );

  return {
    schemaVersion: "1.0.0",

    dateRange: {
      since: asString(dateRange.since) ?? "",
      until: asString(dateRange.until) ?? "",
    },

    records,

    sources: summaries,

    statistics: {
      total: records.length,
      bySource,
      byKind,
    },

    collection: {
      collectedAt: new Date().toISOString(),
      complete,
      warnings: [...new Set(globalWarnings)],
    },
  };
}
