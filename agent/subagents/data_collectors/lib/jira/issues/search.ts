import { jiraGet } from "../client";

export interface JiraIssue {
    id: string;
    key: string;
    self: string;
    fields: Record<string, any>;
}

interface JiraSearchResponse {
    issues: JiraIssue[];
    nextPageToken?: string;
    isLast?: boolean;
}

export interface JiraSearchResult {
    items: JiraIssue[];
    jql: string;
    pagesFetched: number;
    truncated: boolean;
}

export const ISSUE_FIELDS = [
    "summary",
    "description",
    "issuetype",
    "status",
    "priority",
    "assignee",
    "reporter",
    "creator",
    "created",
    "updated",
    "resolutiondate",
    "labels",
    "components",
    "fixVersions",
    "versions",
    "project",
    "duedate",
    "environment",
    "parent",
    "issuelinks",
    "attachment",
    "subtasks",
];

function getJqlDate(
    milliseconds: number
): string {
    return new Date(milliseconds)
        .toISOString()
        .slice(0, 10);
}

export async function searchIssues({
    projectKey,
    since,
    until,
    maxPages,
}: {
    projectKey: string;
    since: string;
    until: string;
    maxPages: number;
}): Promise<JiraSearchResult> {
    const start = Date.parse(since);
    const end = Date.parse(until);

    if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start > end
    ) {
        throw new Error("Invalid Jira date range.");
    }

    // Widen the JQL window to account for Jira timezone differences.
    // The exact UTC window is applied after retrieving results.
    const oneDay = 24 * 60 * 60 * 1000;

    const lowerDate = getJqlDate(start - oneDay);
    const upperDate = getJqlDate(end + 2 * oneDay);

    const jql = [
        `project = ${projectKey}`,
        `updated >= "${lowerDate}"`,
        `updated < "${upperDate}"`,
    ].join(" AND ") + " ORDER BY updated DESC";

    const items: JiraIssue[] = [];

    let nextPageToken: string | undefined;
    let pagesFetched = 0;
    let truncated = false;

    for (let page = 1; page <= maxPages; page++) {
        const params: Record<string, string> = {
            jql,
            maxResults: "100",
            fields: ISSUE_FIELDS.join(","),
        };

        if (nextPageToken) {
            params.nextPageToken = nextPageToken;
        }

        const response = await jiraGet<JiraSearchResponse>(
            "search/jql",
            params
        );

        if (!Array.isArray(response.issues)) {
            throw new Error("Invalid Jira search response.");
        }

        items.push(...response.issues);
        pagesFetched = page;

        nextPageToken = response.nextPageToken || undefined;

        truncated = Boolean(nextPageToken);

        if (!nextPageToken) {
            if (response.isLast === false) {
                truncated = true;
            }

            break;
        }
    }

    // Exact date filtering using the timestamps returned by Jira.
    const filteredItems = items.filter((issue) => {
        const updated = Date.parse(issue.fields.updated ?? "");

        return (
            Number.isFinite(updated) &&
            updated >= start &&
            updated <= end
        );
    });

    return {
        items: filteredItems,
        jql,
        pagesFetched,
        truncated,
    };
}