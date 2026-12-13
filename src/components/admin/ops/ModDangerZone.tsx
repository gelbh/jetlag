import { Button, Stack, Text } from "@mantine/core";
import { useState } from "react";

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
    <Stack gap="sm" data-testid="mod-danger-zone">
      <Button
        variant="default"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide danger zone" : "Show danger zone"}
      </Button>
      {open ? (
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            Coarse session actions. Each asks before it runs.
          </Text>
          <Button variant="default" disabled={busy} onClick={() => onAction("end")}>
            Force end
          </Button>
          <Button variant="default" disabled={busy} onClick={() => onAction("resetBoard")}>
            Reset board
          </Button>
          <Button
            variant="default"
            c="halt"
            disabled={busy}
            onClick={() => onAction("cleanupCode")}
          >
            Cleanup code
          </Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
