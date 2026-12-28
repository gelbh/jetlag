import { Button, Group, Text } from "@mantine/core";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON, DESK_SELECTED_BG } from "../shared/adminSurface";

export function ModCommitShelf({
  statusText,
  onExecute,
  onCancel,
  executeDisabled = false,
  executeBusy = false,
}: {
  statusText: string;
  onExecute: () => void;
  onCancel: () => void;
  executeDisabled?: boolean;
  executeBusy?: boolean;
}) {
  return (
    <Group
      justify="space-between"
      align="center"
      gap="sm"
      wrap="wrap"
      data-testid="mod-commit-shelf"
      px={14}
      py={12}
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        borderRadius: 12,
        border: DESK_HAIRLINE,
        background: DESK_SELECTED_BG,
        boxShadow: "inset 0 0 0 1px color-mix(in oklch, var(--color-flag) 35%, transparent)",
      }}
    >
      <Text size="sm" fw={600} style={{ color: "var(--color-flag)" }} role="status">
        {statusText}
      </Text>
      <Group gap="xs">
        <Button
          size="sm"
          onClick={onExecute}
          disabled={executeDisabled || executeBusy}
          data-testid="admin-board-execute"
        >
          {executeBusy ? "Working…" : "Execute"}
        </Button>
        <Button
          size="sm"
          variant="default"
          onClick={onCancel}
          disabled={executeBusy}
          styles={{ root: DESK_RAISED_BUTTON }}
        >
          Cancel
        </Button>
      </Group>
    </Group>
  );
}
