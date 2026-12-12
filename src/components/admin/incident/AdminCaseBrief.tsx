import { Box, UnstyledButton } from "@mantine/core";
import { useEffect, useId, useRef, useState } from "react";
import {
  type AdminPromptBlock,
  compactAdminPromptDisplay,
  parseAdminPromptDisplay,
  summarizeAdminPromptDisplay,
} from "@/domain/incident/adminPromptDisplay";
import { copyToClipboard } from "@/platform/copyToClipboard";
import { DESK_HAIRLINE } from "../shared/adminSurface";

function AdminPromptReadable({ blocks }: { blocks: readonly AdminPromptBlock[] }) {
  return (
    <Box style={{ display: "grid", gap: 10 }}>
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        switch (block.type) {
          case "title":
            return (
              <Box
                key={key}
                component="p"
                m={0}
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: "var(--color-ink)",
                }}
              >
                {block.text}
              </Box>
            );
          case "heading":
            return (
              <Box
                key={key}
                component="p"
                m={0}
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "var(--color-ink-muted)",
                }}
              >
                {block.text}
              </Box>
            );
          case "list":
            return (
              <Box
                key={key}
                component="ul"
                m={0}
                style={{
                  paddingLeft: 18,
                  display: "grid",
                  gap: 3,
                  color: "var(--color-ink)",
                  fontSize: 13,
                  lineHeight: 1.4,
                }}
              >
                {block.items.map((item, itemIndex) => (
                  <li key={`${key}-${itemIndex}`}>{item}</li>
                ))}
              </Box>
            );
          case "paragraph":
            return (
              <Box
                key={key}
                component="p"
                m={0}
                style={{
                  fontSize: 14,
                  lineHeight: 1.45,
                  color: "var(--color-ink)",
                  whiteSpace: "pre-wrap",
                }}
              >
                {block.text}
              </Box>
            );
          default: {
            const _exhaustive: never = block;
            return _exhaustive;
          }
        }
      })}
    </Box>
  );
}

export function AdminCaseBrief({ meta = "Case brief", text }: { meta?: string; text: string }) {
  const [feedback, setFeedback] = useState<"idle" | "ok" | "error">("idle");
  const [expanded, setExpanded] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();
  const blocks = compactAdminPromptDisplay(parseAdminPromptDisplay(text));
  const summary = summarizeAdminPromptDisplay(blocks);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const onCopy = async () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    const copied = await copyToClipboard(text);
    setFeedback(copied ? "ok" : "error");
    resetTimer.current = setTimeout(() => setFeedback("idle"), 1600);
  };

  const copyLabel =
    feedback === "ok" ? "Copied" : feedback === "error" ? "Copy failed" : "Copy prompt";
  const liveMessage =
    feedback === "ok"
      ? "Prompt copied to clipboard"
      : feedback === "error"
        ? "Could not copy prompt"
        : "";
  const expandLabel = expanded
    ? "Collapse case brief"
    : summary
      ? `Expand case brief, ${summary}`
      : "Expand case brief";

  return (
    <Box
      style={{
        display: "grid",
        gap: 0,
        width: "100%",
        borderRadius: 12,
        background: "var(--color-surface-deep)",
        border: DESK_HAIRLINE,
        overflow: "hidden",
        userSelect: "text",
      }}
    >
      <Box
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "9px 12px 9px 14px",
          borderBottom: expanded ? DESK_HAIRLINE : undefined,
        }}
      >
        <UnstyledButton
          type="button"
          className="admin-unstyled-control"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={expandLabel}
          onClick={() => setExpanded((open) => !open)}
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            gap: 8,
            textAlign: "left",
          }}
        >
          <Box
            component="span"
            aria-hidden="true"
            style={{
              flex: "none",
              width: 14,
              fontSize: 11,
              color: "var(--color-ink-muted)",
              transform: expanded ? "rotate(90deg)" : undefined,
              transition: "transform 120ms ease",
            }}
          >
            ▸
          </Box>
          <Box
            component="span"
            style={{
              flex: "none",
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: "0.02em",
              color: "var(--color-ink-muted)",
            }}
          >
            {meta}
          </Box>
          {!expanded ? (
            <Box
              component="span"
              aria-hidden="true"
              style={{
                fontSize: 13,
                color: "var(--color-ink)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {summary}
            </Box>
          ) : null}
        </UnstyledButton>
        <UnstyledButton
          type="button"
          className="admin-unstyled-control"
          aria-label={copyLabel}
          onClick={() => void onCopy()}
          style={{
            flex: "none",
            fontSize: 12,
            fontWeight: 600,
            color: feedback === "error" ? "var(--color-status-error)" : "var(--color-flag)",
            padding: "5px 8px",
            borderRadius: 8,
          }}
        >
          {copyLabel}
        </UnstyledButton>
      </Box>
      <Box component="p" m={0} aria-live="polite" className="sr-only">
        {liveMessage}
      </Box>
      <Box
        id={panelId}
        role="region"
        aria-label={meta}
        hidden={!expanded}
        style={{
          padding: expanded ? "12px 14px 14px" : 0,
          maxHeight: expanded ? "16rem" : 0,
          overflow: "auto",
        }}
      >
        {expanded ? <AdminPromptReadable blocks={blocks} /> : null}
      </Box>
    </Box>
  );
}
