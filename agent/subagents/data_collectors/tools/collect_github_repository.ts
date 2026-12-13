import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  collectGitHubRepository,
} from "../lib/github/collect";

export default defineTool({
  description: "Collect GitHub repository evidence.",

  inputSchema: z.object({
    repository: z.string().min(1),
    since: z.string().min(1),
    until: z.string().min(1),
    maxPages: z.number().int().min(1).max(10).default(2),
    maxDetailedPullRequests: z.number()
      .int()
      .min(0)
      .max(10)
      .default(3),
  }),

  execute(input) {
    return collectGitHubRepository(input);
  },
});