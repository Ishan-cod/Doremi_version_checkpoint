
import { defineSchedule } from "eve/schedules";

const optionalEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env?.[name];

const githubRepo = optionalEnv("GITHUB_REPO");
const slackChannel = optionalEnv("SLACK_CHANNEL");
const jiraProjectKey = optionalEnv("JIRA_PROJECT_KEY");

const configuredSources = [
  githubRepo ? `GitHub repository: ${githubRepo}` : undefined,
  slackChannel ? `Slack channel: ${slackChannel}` : undefined,
  jiraProjectKey ? `Jira project key: ${jiraProjectKey}` : undefined,
].filter((source): source is string => Boolean(source));

const sourceInstructions = configuredSources.length > 0
  ? `Configured sources:\n${configuredSources.map((source) => `- ${source}`).join("\n")}`
  : "No source identifiers are configured. Ask the user for the GitHub repository, Slack channel, and/or Jira project key needed for the analysis before calling the tool.";

export default defineSchedule({
  cron: "0 16 * * 4",
  timezone: "Asia/Kolkata",

  content: `
    Analyze product changes from the previous 7 days.

    At execution time, set until to the current time and since to exactly
    seven days earlier. Use full ISO 8601 timestamps with the Asia/Kolkata
    offset (+05:30), for example YYYY-MM-DDTHH:mm:ss+05:30.

    ${sourceInstructions}

    When at least one source is configured, call run_release_analysis with
    the since and until timestamps and only configured source fields:
    github.repository, slack.channelName, and/or jira.projectKey. If none are
    configured, ask for the missing source identifiers instead of calling it.
  `,
});
