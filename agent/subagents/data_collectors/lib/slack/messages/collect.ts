import { findChannel } from "../channels/list";

import { getChannelHistory } from "./history";
import { getThreadReplies } from "./replies";

export async function collectSlackChannel({
  channelName,
  since,
  until,
  maxPages = 5,
  maxThreadRoots = 10,
}: {
  channelName: string;
  since: string;
  until: string;
  maxPages?: number;
  maxThreadRoots?: number;
}) {
  const start = Date.parse(since);
  const end = Date.parse(until);

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start > end
  ) {
    throw new Error("Invalid date range.");
  }

  // 1. Resolve channel.
  const { channel, pagination: channelPagination } =
    await findChannel(channelName);

  // 2. Retrieve channel history.
  const history = await getChannelHistory(
    channel.id,
    since,
    until,
    maxPages
  );

  // 3. Find messages which have threads.
  const threadRoots = history.items.filter(
    (message) => (message.reply_count ?? 0) > 0
  );

  const selectedRoots = threadRoots.slice(
    0,
    maxThreadRoots
  );

  const threads: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  // 4. Retrieve thread replies sequentially.
  // This avoids creating a burst of Slack API requests.
  for (const root of selectedRoots) {
    try {
      const result = await getThreadReplies(
        channel.id,
        root.ts,
        since,
        until,
        maxPages
      );

      threads.push({
        parentTs: root.ts,
        parent: root,
        replies: result.items,
        pagination: {
          pagesFetched: result.pagesFetched,
          truncated: result.truncated,
        },
      });

      if (result.truncated) {
        warnings.push(
          `Thread ${root.ts} has additional pages.`
        );
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      warnings.push(
        `Failed to collect thread ${root.ts}: ${message}`
      );

      threads.push({
        parentTs: root.ts,
        parent: root,
        replies: [],
        error: message,
      });
    }
  }

  if (history.truncated) {
    warnings.push("Channel history reached the page limit.");
  }

  if (channelPagination.truncated) {
    warnings.push("Channel discovery reached the page limit.");
  }

  if (threadRoots.length > selectedRoots.length) {
    warnings.push(
      `Only ${selectedRoots.length} of ${threadRoots.length} threads were collected.`
    );
  }

  const humanMessageCount = history.items.length + threads.reduce(
    (count, thread) => count + (Array.isArray(thread.replies) ? thread.replies.length : 0),
    0
  );
  if (humanMessageCount > 50) {
    warnings.push("Slack evidence was capped at the 50 most recent human messages.");
  }

  return {
    source: "slack",

    channel: {
      id: channel.id,
      name: channel.name,
      isPrivate: channel.is_private ?? false,
    },

    dateRange: {
      since,
      until,
    },

    messages: {
      total: history.items.length,
      items: history.items,
      pagination: {
        pagesFetched: history.pagesFetched,
        truncated: history.truncated || humanMessageCount > 50,
      },
    },

    threads: {
      total: threadRoots.length,
      collected: threads.length,
      items: threads,
    },

    collection: {
      collectedAt: new Date().toISOString(),
      complete: warnings.length === 0,
      warnings,
    },
  };
}
