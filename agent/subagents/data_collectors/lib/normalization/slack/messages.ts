import type {
  EvidenceRecord,
} from "../types";

import {
  asArray,
  asObject,
  asNumber,
  asString,
  emptyTimestamps,
  unknownLifecycle,
} from "../utils";

function slackTimestamp(value: unknown): string | null {
  const seconds = Number(value);

  if (!Number.isFinite(seconds)) return null;

  const date = new Date(seconds * 1000);

  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
}

function normalizeSlackActor(
  message: Record<string, unknown>
) {
  const userId =
    asString(message.user) ??
    asString(message.bot_id);

  if (!userId) return null;

  return {
    id: userId,
    name: null,
    username: null,
    avatarUrl: null,
    url: null,
  };
}

interface MessageEntry {
  message: unknown;
  parentTs: string | null;
  parent: unknown | null;
  isReply: boolean;
}

export function normalizeSlackCollection(
  input: unknown
): EvidenceRecord[] {
  const data = asObject(input);

  const channel = asObject(data.channel);

  const channelId = asString(channel.id) ?? "unknown";
  const channelName = asString(channel.name) ?? "unknown";

  const messagesData = asObject(data.messages);
  const threadsData = asObject(data.threads);

  const entries: MessageEntry[] = [];

  const seen = new Set<string>();

  // 1. Add original channel messages.
  for (const value of asArray(messagesData.items)) {
    const message = asObject(value);
    if (message.bot_id || message.subtype === "bot_message") continue;
    const ts = asString(message.ts);

    if (!ts) continue;

    const identity = `${channelId}:${ts}`;

    if (seen.has(identity)) continue;

    seen.add(identity);

    const replyCount = asNumber(message.reply_count) ?? 0;

    entries.push({
      message: value,
      parentTs:
        asString(message.thread_ts) ??
        (replyCount > 0 ? ts : null),
      parent: null,
      isReply: false,
    });
  }

  // 2. Add thread replies without duplicating parent messages.
  for (const value of asArray(threadsData.items)) {
    const thread = asObject(value);

    const parentTs =
      asString(thread.parentTs) ??
      asString(asObject(thread.parent).ts);

    const parent = thread.parent ?? null;

    for (const reply of asArray(thread.replies)) {
      const message = asObject(reply);
      if (message.bot_id || message.subtype === "bot_message") continue;
      const ts = asString(message.ts);

      if (!ts) continue;

      const identity = `${channelId}:${ts}`;

      if (seen.has(identity)) continue;

      seen.add(identity);

      entries.push({
        message: reply,
        parentTs,
        parent,
        isReply: true,
      });
    }
  }

  const collectedAt =
    asString(asObject(data.collection).collectedAt) ??
    new Date().toISOString();

  const recentHumanEntries = entries
    .sort((a, b) => {
      const tsA = Number(asString(asObject(a.message).ts) ?? 0);
      const tsB = Number(asString(asObject(b.message).ts) ?? 0);
      return tsB - tsA;
    })
    .slice(0, 50);

  return recentHumanEntries.map((entry) => {
    const message = asObject(entry.message);

    const ts = asString(message.ts) ?? "";

    const rawText = asString(message.text);
    const text = rawText && rawText.length > 500
      ? `${rawText.slice(0, 500 - "… [truncated]".length)}… [truncated]`
      : rawText;

    const timestamp = slackTimestamp(ts);

    const edited = asObject(message.edited);

    const timestamps = emptyTimestamps();

    timestamps.createdAt = timestamp;
    timestamps.authoredAt = timestamp;
    timestamps.updatedAt = slackTimestamp(edited.ts);

    const replyCount = asNumber(message.reply_count) ?? 0;

    const threadRootTs =
      entry.parentTs ??
      asString(message.thread_ts);

    return {
      id: `slack:${channelId}:message:${ts}`,

      source: "slack",
      kind: "message",

      scope: {
        type: "channel",
        id: channelId,
        name: channelName,
      },

      externalId: `${channelId}:${ts}`,

      title: text?.split("\n")[0] || "Slack message",

      description: text,

      url: null,

      author: normalizeSlackActor(message),

      providerStatus: asString(message.subtype),

      labels: [],

      timestamps,

      lifecycle: unknownLifecycle(),

      content: {
        channelId,
        channelName,

        messageType: asString(message.type),
        subtype: asString(message.subtype),

        threadRootTs,
        isThreadReply: entry.isReply,
        replyCount,

        files: asArray(message.files),
        attachments: asArray(message.attachments),
        blocks: asArray(message.blocks),

        reactions: asArray(message.reactions),
      },

      provenance: {
        provider: "slack",

        apiUrl: entry.isReply
          ? "https://slack.com/api/conversations.replies"
          : "https://slack.com/api/conversations.history",

        collectedAt,
      },
    };
  });
}
