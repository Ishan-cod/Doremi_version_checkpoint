export function adfToText(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }

  const chunks: string[] = [];

  function visit(node: unknown): void {
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }

    if (typeof node !== "object" || node === null) {
      return;
    }

    const obj = node as Record<string, unknown>;

    if (obj.type === "text" && typeof obj.text === "string") {
      chunks.push(obj.text);
      return;
    }

    if (obj.type === "hardBreak") {
      chunks.push("\n");
      return;
    }

    if (Array.isArray(obj.content)) {
      visit(obj.content);
    }

    if (
      ["paragraph", "heading", "listItem", "blockquote"].includes(
        String(obj.type)
      )
    ) {
      chunks.push("\n");
    }
  }

  visit(value);

  const text = chunks
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text || null;
}