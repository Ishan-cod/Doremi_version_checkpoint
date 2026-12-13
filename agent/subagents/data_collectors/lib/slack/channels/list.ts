import {
  slackPaginate,
} from "../client";

export interface SlackChannel {
  id: string;
  name: string;
  is_private?: boolean;
  is_archived?: boolean;
  is_member?: boolean;
}

export async function listChannels(maxPages = 10) {
  const params = { exclude_archived: "true" };
  try {
    return await slackPaginate<SlackChannel>(
      "conversations.list",
      { ...params, types: "public_channel,private_channel" },
      "channels",
      maxPages,
      200
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("missing_scope")) throw error;

    return slackPaginate<SlackChannel>(
      "conversations.list",
      { ...params, types: "public_channel" },
      "channels",
      maxPages,
      200
    );
  }
}

export async function findChannel(channelName: string) {
  const identifier = channelName.trim();
  const name = identifier
    .replace(/^#/, "")
    .trim()
    .toLowerCase();

  const result = await listChannels();

  const channel = result.items.find(
    (item) =>
      item.id === identifier || item.name.toLowerCase() === name
  );

  if (!channel) {
    throw new Error(
      `Channel "${identifier}" was not found or is not accessible to the Slack app.`
    );
  }

  if (channel.is_member === false) {
    throw new Error(
      `The Slack bot is not a member of #${channel.name}. Invite it to the channel.`
    );
  }

  return {
    channel,
    pagination: {
      pagesFetched: result.pagesFetched,
      truncated: result.truncated,
    },
  };
}
