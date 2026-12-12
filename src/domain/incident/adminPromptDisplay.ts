export type AdminPromptBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: string[] }
  | { type: "paragraph"; text: string };

function stripInlineCode(value: string): string {
  return value.replace(/`([^`]+)`/g, "$1");
}

function humanizeReportedAt(value: string): string {
  const match = value.match(/^Reported at:\s*(.+)$/i);
  if (!match) return value;
  const raw = match[1]?.trim() ?? "";
  if (!raw || raw === "—") return value;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return `Reported at: ${raw}`;
  return `Reported at: ${date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })}`;
}

function humanizeListItem(value: string): string {
  const cleaned = stripInlineCode(value.replace(/^[-*]\s+/, "").trim());
  return humanizeReportedAt(cleaned);
}

/**
 * Turns the frozen admin-prompt markdown into display blocks (no markdown chrome).
 * Copy paths should keep the raw markdown from `buildAdminPrompt`.
 */
export function parseAdminPromptDisplay(markdown: string): AdminPromptBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: AdminPromptBlock[] = [];
  let listItems: string[] = [];
  let paragraph: string[] = [];

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push({ type: "list", items: listItems });
    listItems = [];
  };

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: "paragraph", text: stripInlineCode(paragraph.join(" ").trim()) });
    paragraph = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      flushParagraph();
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushList();
      flushParagraph();
      blocks.push({ type: "title", text: stripInlineCode(trimmed.slice(3).trim()) });
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushList();
      flushParagraph();
      blocks.push({ type: "heading", text: stripInlineCode(trimmed.slice(4).trim()) });
      continue;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      flushParagraph();
      listItems.push(humanizeListItem(trimmed));
      continue;
    }

    flushList();
    paragraph.push(trimmed);
  }

  flushList();
  flushParagraph();
  return blocks;
}

const HIDDEN_WHEN_COMPACT = new Set(["player note", "incident report"]);

/** Headings that end a hidden Player-note section (buildAdminPrompt order). */
const COMPACT_RESUME_HEADINGS = new Set([
  "session",
  "diagnostics",
  "client errors",
  "recent ops",
  "posthog",
]);

/**
 * Desk chat view: drop the case-file quote (Player note) and the redundant title.
 * After a hidden heading, skip until a known resume heading (not a forged `###` in the note).
 */
export function compactAdminPromptDisplay(blocks: readonly AdminPromptBlock[]): AdminPromptBlock[] {
  const out: AdminPromptBlock[] = [];
  let skippingSection = false;

  for (const block of blocks) {
    if (block.type === "title" && HIDDEN_WHEN_COMPACT.has(block.text.toLowerCase())) {
      skippingSection = false;
      continue;
    }
    if (block.type === "heading") {
      const heading = block.text.toLowerCase();
      if (HIDDEN_WHEN_COMPACT.has(heading)) {
        skippingSection = true;
        continue;
      }
      if (skippingSection && !COMPACT_RESUME_HEADINGS.has(heading)) {
        continue;
      }
      skippingSection = false;
      out.push(block);
      continue;
    }
    if (skippingSection) {
      continue;
    }
    out.push(block);
  }
  return out;
}

/** One-line collapsed summary for the chat prompt rail (use compacted blocks). */
export function summarizeAdminPromptDisplay(blocks: readonly AdminPromptBlock[]): string {
  let session: string | null = null;
  let reported: string | null = null;
  for (const block of blocks) {
    if (block.type !== "list") continue;
    for (const item of block.items) {
      const sessionMatch = item.match(/^Session code:\s*(.+)$/i)?.[1]?.trim();
      const reportedMatch = item.match(/^Reported at:\s*(.+)$/i)?.[1]?.trim();
      if (sessionMatch && sessionMatch !== "—" && !session) session = sessionMatch;
      if (reportedMatch && reportedMatch !== "—" && !reported) reported = reportedMatch;
    }
  }
  const facts = [session, reported].filter((fact): fact is string => Boolean(fact));
  return facts.length > 0 ? facts.join(" · ") : "Diagnostics ready";
}
