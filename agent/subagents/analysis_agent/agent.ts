import { defineAgent } from "eve";
import {model} from "../../../model/index"

export default defineAgent({
    description: `
    Analyzes correlated GitHub, Slack and Jira evidence
    to determine what product changes actually mean.

    Evaluates customer impact, implementation status,
    release status, customer availability and required actions.

    Returns structured product change assessments with
    supporting evidence, contradictions and missing information.

    Does not collect data or write release notes.
  `,

    model: model,
    modelContextWindowTokens: 128_000,
    defaultTools: false,

    tool: false,
});
