import {
  jiraGet,
} from "../client";

import {
  ISSUE_FIELDS,
  type JiraIssue,
} from "./search";

export async function getIssueDetails(
  issueKey: string
): Promise<JiraIssue> {
  return jiraGet<JiraIssue>(
    `issue/${encodeURIComponent(issueKey)}`,
    {
      fields: ISSUE_FIELDS.join(","),
    }
  );
}