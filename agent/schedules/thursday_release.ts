
import { defineSchedule } from "eve/schedules";

const optionalEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env?.[name];

const githubRepo = optionalEnv("GITHUB_REPO");

export default defineSchedule({
  cron: "0 6 * * 4",
  timezone: "Asia/Kolkata",

  content: `
    Create a GitHub release report for the previous 7 days.

    Calculate the date range at execution time:
    - endDate: Today's date in Asia/Kolkata.
    - startDate: Exactly 7 days before endDate.

    Format both dates as YYYY-MM-DD.

    GitHub repository: ${githubRepo ?? "OWNER/REPO"}

    Analyze commits, pull requests, releases and other
    relevant repository activity within this date range.
    
    Generate a structured release report.
  `,
});
