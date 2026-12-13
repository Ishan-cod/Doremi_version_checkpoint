
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

async function main() {
    const [
        source,
        identifier,
        since,
        until,
    ] = process.argv.slice(2);

    if (!source || !identifier || !since || !until) {
        throw new Error(
            "Usage: tsx scripts/test-collectors.ts <github|slack|jira> <identifier> <since> <until>"
        );
    }

    if (
        !Number.isFinite(Date.parse(since)) ||
        !Number.isFinite(Date.parse(until)) ||
        Date.parse(since) > Date.parse(until)
    ) {
        throw new Error("Invalid date range.");
    }

    const startedAt = Date.now();

    console.log(`\nTesting ${source} collector...`);

    let result: any;

    switch (source) {
        case "github": {
            const {
                collectGitHubRepository,
            } = await import(
                "../subagents/data_collectors/lib/github/collect.js"
            );

            result = await collectGitHubRepository({
                repository: identifier,
                since,
                until,
                maxPages: 1,
                maxDetailedPullRequests: 1,
            });

            break;
        }

        case "slack": {
            const {
                collectSlackChannel,
            } = await import(
                "../subagents/data_collectors/lib/slack/messages/collect.js"
            );

            result = await collectSlackChannel({
                channelName: identifier,
                since,
                until,
                maxPages: 1,
                maxThreadRoots: 1,
            });

            break;
        }

        case "jira": {
            const {
                collectJiraProject,
            } = await import(
                "../subagents/data_collectors/lib/jira/issues/collect.js"
            );

            result = await collectJiraProject({
                projectKey: identifier,
                since,
                until,
                maxPages: 1,
                maxDetailedIssues: 1,
            });

            break;
        }

        default:
            throw new Error(`Unknown collector: ${source}`);
    }

    const duration = ((Date.now() - startedAt) / 1000).toFixed(2);

    // Print only useful metadata, never the entire API response.
    let summary: Record<string, unknown>;

    if (source === "github") {
        summary = {
            repository: result.repository,
            pullRequests: result.pullRequests?.total,
            commits: result.commits?.total,
            issues: result.issues?.total,
            enrichedPRs: result.pullRequests?.details?.length,
        };
    } else if (source === "slack") {
        summary = {
            channel: result.channel,
            messages: result.messages?.total,
            threads: result.threads?.total,
            collectedThreads: result.threads?.collected,
        };
    } else {
        summary = {
            project: result.project,
            ticketsFound: result.search?.total,
            enrichedTickets: result.enrichedTickets?.total,
        };
    }

    console.log("\n========== RESULT ==========");

    console.log(
        JSON.stringify(
            {
                source,
                durationSeconds: duration,
                summary,
                collection: result.collection,
            },
            null,
            2
        )
    );

    console.log("\n========== SUCCESS ==========\n");
}

main().catch((error) => {
    console.error("\n========== FAILED ==========");

    console.error(
        error instanceof Error ? error.message : error
    );

    process.exitCode = 1;
});
