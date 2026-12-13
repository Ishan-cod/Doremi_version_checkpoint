export type MatchMethod =
  | "jira_key"
  | "github_url"
  | "github_repo_reference"
  | "github_pr_reference"
  | "commit_sha";

export type MatchConfidence = "high" | "medium";

export interface CorrelationEdge {
  fromRecordId: string;
  toRecordId: string;

  fromSource: string;
  toSource: string;

  method: MatchMethod;

  matchedReference: string;

  confidence: MatchConfidence;
}

export interface EvidenceGroup {
  id: string;

  recordIds: string[];

  sources: string[];

  edges: CorrelationEdge[];

  confidence: MatchConfidence;
}

export interface CorrelationResult {
  groups: EvidenceGroup[];

  unmatchedRecordIds: string[];

  statistics: {
    recordsConsidered: number;
    recordsMatched: number;
    unmatched: number;

    edges: number;
    groups: number;

    referencesFound: number;
    referencesMatched: number;
  };
}