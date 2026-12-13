import {
  slackPaginate,
} from "../client";

export interface SlackMessage {
  type?: string;
  user?: string;
  text?: string;
  ts: string;
  thread_ts?: string;
  reply_count?: number;
  reply_users?: string[];
  bot_id?: string;
  subtype?: string;
  files?: unknown[];
  attachments?: unknown[];
  blocks?: unknown[];
}

function toSlackTimestamp(date: string): string {
  const milliseconds = Date.parse(date);

  if (!Number.isFinite(milliseconds)) {
    throw new Error(`Invalid date: ${date}`);
  }

  return (milliseconds / 1000).toFixed(6);
}

export async function getChannelHistory(
  channelId: string,
  since: string,
  until: string,
  maxPages = 5,
) {
  const oldest = toSlackTimestamp(since);
  const latest = toSlackTimestamp(until);

  const result = await slackPaginate<SlackMessage>(
    "conversations.history",
    {
      channel: channelId,
      oldest,
      latest,
      inclusive: "true",
    },
    "messages",
    maxPages
  );

  const start = Date.parse(since);
  const end = Date.parse(until);

  const items = result.items.filter((message) => {
    if (message.bot_id || message.subtype === "bot_message") return false;

    const timestamp = Number(message.ts) * 1000;

    return (
      Number.isFinite(timestamp) &&
      timestamp >= start &&
      timestamp <= end
    );
  });

  // Keep messages chronologically ordered.
  items.sort((a, b) => Number(b.ts) - Number(a.ts));
  const capped = items.length > 50;

  return {
    ...result,
    items: items.slice(0, 50),
    truncated: result.truncated || capped,
  };
}
