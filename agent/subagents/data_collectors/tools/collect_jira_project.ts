import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  collectJiraProject,
} from "../lib/jira/issues/collect";

export default defineTool({
  description: `
    Collect Jira tickets from a specified Jira project.

    Inputs:
    - projectKey: Jira project key, such as BILL.
    - since: Start of collection period (ISO 8601).
    - until: End of collection period (ISO 8601).

    Collects:
    - Jira issues and ticket metadata
    - Descriptions
    - Comments and discussions
    - Complete accessible changelogs
    - Ticket relationships and release metadata

    Returns raw structured Jira evidence.

    Does not summarize tickets or generate release notes.
  `,

  inputSchema: z.object({
    projectKey: z.string()
      .regex(/^[A-Z][A-Z0-9_]*$/),

    since: z.string().min(1),

    until: z.string().min(1),

    maxPages: z.number()
      .int()
      .min(1)
      .max(10)
      .default(5),

    maxDetailedIssues: z.number()
      .int()
      .min(0)
      .max(25)
      .default(10),
  }),

  async execute({
    projectKey,
    since,
    until,
    maxPages,
    maxDetailedIssues,
  }) {
    return collectJiraProject({
      projectKey,
      since,
      until,
      maxPages,
      maxDetailedIssues,
    });
  },
});