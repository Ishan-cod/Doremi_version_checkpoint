import { defineInstrumentation } from "eve/instrumentation";
import { debugLog } from "#lib/debug.js";

function logEvent(event: unknown): void {
  debugLog("runtime-event", event, true);
}

export default defineInstrumentation({
  // eve records full event content in development traces. Keep production
  // instrumentation to lifecycle metadata unless EVE_DEBUG is explicitly set.
  tracePolicy: ({ environment }) => ({
    emit: true,
    recordInputs: environment === "development" || process.env.EVE_DEBUG === "true",
    recordOutputs: environment === "development" || process.env.EVE_DEBUG === "true",
  }),
  events: {
    "session.started": logEvent,
    "session.ended": logEvent,
    "delivery.consumed": logEvent,
    "delivery.settled": logEvent,
    "turn.started": logEvent,
    "turn.settled": logEvent,
    "model.started": logEvent,
    "model.retried": logEvent,
    "model.settled": logEvent,
    "model.call.started": logEvent,
    "model.call.settled": logEvent,
    "call.requested": logEvent,
    "call.settled": logEvent,
    "interaction.opened": logEvent,
    "interaction.settled": logEvent,
    "memory.operation.started": logEvent,
    "memory.operation.settled": logEvent,
  },
});
