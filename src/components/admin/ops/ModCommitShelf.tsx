import { Button, Group, Paper, Text } from "@mantine/core";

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
    <Paper
      withBorder
      p="sm"
      radius="sm"
      data-testid="mod-commit-shelf"
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        background: "var(--mantine-color-body)",
        borderColor: "var(--color-rule)",
      }}
    >
      <Group justify="space-between" align="center" gap="sm" wrap="wrap">
        <Text size="sm" c="flag" role="status">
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
          <Button size="sm" variant="default" onClick={onCancel} disabled={executeBusy}>
            Cancel
          </Button>
        </Group>
      </Group>
    </Paper>
  );
}
