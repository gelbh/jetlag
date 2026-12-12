import { Box } from "@mantine/core";
import { DESK_HAIRLINE, RAISED_BG } from "../shared/adminSurface";

export function formatIncidentClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso || "-";
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function AdminIncidentMessage({
  tone,
  meta,
  text,
}: {
  tone: "player" | "admin" | "system";
  meta: string;
  text: string;
}) {
  const fromAdmin = tone === "admin";

  return (
    <Box
      data-sender={tone}
      style={{
        display: "grid",
        gap: 4,
        maxWidth: "min(32rem, 88%)",
        alignSelf: fromAdmin ? "flex-end" : "flex-start",
        textAlign: fromAdmin ? "right" : "left",
        userSelect: "text",
      }}
    >
      <Box component="span" style={{ fontSize: 12, color: "var(--color-ink-muted)" }}>
        {meta}
      </Box>
      <Box
        style={{
          borderRadius: fromAdmin ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
          padding: "10px 13px",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          textAlign: "left",
          fontSize: 14,
          lineHeight: 1.45,
          color: tone === "system" ? "var(--color-ink-muted)" : "var(--color-ink)",
          background:
            tone === "admin"
              ? "var(--color-flag-soft)"
              : tone === "system"
                ? "transparent"
                : RAISED_BG,
          border:
            tone === "system"
              ? "0.5px dashed color-mix(in oklch, var(--color-rule) 65%, transparent)"
              : tone === "player"
                ? DESK_HAIRLINE
                : undefined,
          boxShadow: fromAdmin
            ? "inset 0 0 0 1px color-mix(in oklch, var(--color-flag) 28%, transparent)"
            : undefined,
        }}
      >
        {text}
      </Box>
    </Box>
  );
}
