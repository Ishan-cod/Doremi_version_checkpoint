import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  collectSlackChannel,
} from "../lib/slack/messages/collect";

export default defineTool({
  description: `
    Collect messages and discussions from a Slack channel.

    Inputs:
    - channelName: Channel name (product or #product) or channel ID (C0123456789).
    - since: Beginning of collection period in ISO 8601.
    - until: End of collection period in ISO 8601.

    The tool discovers the channel ID, retrieves messages,
    and collects replies to threaded messages.

    Returns raw Slack evidence, timestamps, author IDs,
    attachments, threads and collection warnings.

    Does not generate summaries or make product decisions.
  `,

  inputSchema: z.object({
    channelName: z.string().min(1),

    since: z.string().min(1),

    until: z.string().min(1),

    maxPages: z.number()
      .int()
      .min(1)
      .max(10)
      .default(5),

    maxThreadRoots: z.number()
      .int()
      .min(0)
      .max(20)
      .default(5),
  }),

  async execute({
    channelName,
    since,
    until,
    maxPages,
    maxThreadRoots,
  }) {
    return collectSlackChannel({
      channelName,
      since,
      until,
      maxPages,
      maxThreadRoots,
    });
  },
});
