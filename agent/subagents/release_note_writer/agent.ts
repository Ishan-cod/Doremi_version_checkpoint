import { defineAgent } from "eve";
import {model} from "../../../model/index"


export default defineAgent({
  description: `
  Writes customer-facing release notes and internal product
  change briefings from approved product-change assessments.

  Produces concise, accurate and audience-appropriate drafts.

  Does not collect evidence, analyze product changes,
  determine release eligibility or approve publication.
`,

  model: model,
  modelContextWindowTokens: 128_000,
  defaultTools: false,

  tool: false,
});
