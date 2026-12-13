import { defineAgent } from "eve";
import {model} from "../../../model/index"


export default defineAgent({
  description: `
    Data collection coordinator.

    Responsible for collecting information from external sources
    such as GitHub, Slack, ticket trackers and deployment systems.

    Delegate source-specific collection to the appropriate tools.
    Never invent missing data
    Return collected evidence in structured form, preserving
    source URLs, timestamps and collection completeness.
  `,

  model: model,
  modelContextWindowTokens: 128_000,
  defaultTools: false,
  tool: false,
});
