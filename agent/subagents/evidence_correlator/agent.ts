import { defineAgent } from "eve";
import {model} from "../../../model/index"


export default defineAgent({
    description: `
    Evaluates candidate pairs of GitHub, Slack and Jira evidence
    to determine whether they describe the same underlying
    product change.

    Uses contextual reasoning, not just keyword overlap.

    Returns structured relationship decisions with exact
    supporting quotations from both source records.

    Cannot collect external data or modify source records.
  `,

    model: model,
    modelContextWindowTokens: 128_000,
    defaultTools: false,

    // Only the authored correlation workflow can invoke this agent.
    tool: false,
});
