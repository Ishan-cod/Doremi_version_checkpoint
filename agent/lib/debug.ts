const MAX_LOG_LENGTH = 12_000;

const SECRET_KEY = /token|secret|password|authorization|api[-_]?key|credential/i;

function redact(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) ? "[REDACTED]" : redact(item, seen),
    ])
  );
}

/** Structured debug output for eve's local log stream (`eve dev` / `eve logs`). */
export function debugLog(label: string, value?: unknown, always = false): void {
  if (!always && process.env.NODE_ENV === "production" && process.env.EVE_DEBUG !== "true") {
    return;
  }

  let detail = "";
  if (value !== undefined) {
    try {
      detail = JSON.stringify(redact(value));
    } catch {
      detail = String(value);
    }
    if (detail.length > MAX_LOG_LENGTH) {
      detail = `${detail.slice(0, MAX_LOG_LENGTH)}… [truncated]`;
    }
  }

  console.log(`[eve-debug] ${new Date().toISOString()} ${label}${detail ? ` ${detail}` : ""}`);
}

export async function debugCall<T>(
  name: string,
  input: unknown,
  run: () => T | Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  debugLog(`${name}:start`, input);
  try {
    const output = await run();
    debugLog(`${name}:finish (${Date.now() - startedAt}ms)`, output);
    return output;
  } catch (error) {
    debugLog(`${name}:error (${Date.now() - startedAt}ms)`, error);
    throw error;
  }
}
