import { Box, Button, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON } from "../shared/adminSurface";

export type ModDangerAction = "end" | "resetBoard" | "cleanupCode";

export function ModDangerZone({
  busy,
  onAction,
}: {
  busy: boolean;
  onAction: (action: ModDangerAction) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Box
      component="section"
      data-testid="mod-danger-zone"
      style={{
        borderRadius: 16,
        border: open
          ? "0.5px solid color-mix(in oklch, var(--color-halt) 55%, transparent)"
          : DESK_HAIRLINE,
        background: open
          ? "color-mix(in oklch, var(--color-halt-soft) 70%, var(--color-canvas))"
          : "var(--color-canvas)",
        overflow: "hidden",
      }}
    >
      <Stack gap={0}>
        <Box px={16} py={12}>
          <Button
            variant="default"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            styles={{
              root: {
                ...DESK_RAISED_BUTTON,
                width: "100%",
                color: open ? "var(--color-halt)" : "var(--color-ink)",
                border: open
                  ? "0.5px solid color-mix(in oklch, var(--color-halt) 45%, transparent)"
                  : DESK_HAIRLINE,
              },
            }}
          >
            {open ? "Hide danger zone" : "Show danger zone"}
          </Button>
        </Box>
        {open ? (
          <Stack gap="xs" px={16} pb={16}>
            <Text size="sm" style={{ color: "var(--color-ink-muted)" }}>
              Coarse session actions. Each asks before it runs.
            </Text>
            <Button
              variant="default"
              disabled={busy}
              onClick={() => onAction("end")}
              styles={{ root: DESK_RAISED_BUTTON }}
            >
              Force end
            </Button>
            <Button
              variant="default"
              disabled={busy}
              onClick={() => onAction("resetBoard")}
              styles={{ root: DESK_RAISED_BUTTON }}
            >
              Reset board
            </Button>
            <Button
              variant="filled"
              disabled={busy}
              onClick={() => onAction("cleanupCode")}
              styles={{
                root: {
                  background: "var(--color-halt)",
                  color: "var(--color-flag-ink)",
                  border: "none",
                },
              }}
            >
              Cleanup code
            </Button>
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
}
