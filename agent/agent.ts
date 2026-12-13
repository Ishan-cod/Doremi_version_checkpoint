import { defineAgent } from "eve";
import {model} from "../model/index"


export default defineAgent({
  model: model,
  modelContextWindowTokens: 128_000,
});
