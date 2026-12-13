import {
  slackPaginate,
} from "../client";

import type {
  SlackMessage,
} from "./history";

export async function getThreadReplies(
  channelId: string,
  threadTs: string,
  since: string,
  until: string,
  maxPages = 5,
) {
  const result = await slackPaginate<SlackMessage>(
    "conversations.replies",
    {
      channel: channelId,
      ts: threadTs,
      oldest: (Date.parse(since) / 1000).toFixed(6),
      latest: (Date.parse(until) / 1000).toFixed(6),
      inclusive: "true",
    },
    "messages",
    maxPages
  );

  // Slack includes the parent message in the thread response.
  // We already have it from conversations.history.
  const replies = result.items.filter(
    (message) =>
      message.ts !== threadTs &&
      !message.bot_id &&
      message.subtype !== "bot_message"
  );

  replies.sort((a, b) => Number(a.ts) - Number(b.ts));

  return {
    ...result,
    items: replies,
  };
}
