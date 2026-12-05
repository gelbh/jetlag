import { Alert, Box, Button, Group, Text } from "@mantine/core";
import { useState } from "react";
import type { IncidentRecord } from "@/domain/incident/incidentTypes";
import {
  buildPosthogAlertTriagePrompt,
  POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY,
} from "@/domain/incident/posthogAlertTriagePrompt";
import { copyToClipboard } from "@/platform/copyToClipboard";
import { updateIncidentStatus } from "@/services/incident/incidentApi";
import { AdminConfirm } from "../shared/AdminConfirm";
import type { NeedsYouRow } from "../table/needsYouRows";

export type BulkCloseAction = "suppress" | "resolve";

function eligiblePosthogIncidents(rows: readonly NeedsYouRow[], keys: ReadonlySet<string>) {
  return rows.flatMap((row) => {
    if (!keys.has(row.key) || row.kind !== "incident" || !row.incident?.posthogIssue) {
      return [];
    }
    return [row.incident];
  });
}

export function NeedsYouBulkBar({
  rows,
  selectedKeys,
  incidents,
  onSelectionClear,
  updateStatusFn = updateIncidentStatus,
  copyFn = copyToClipboard,
}: {
  rows: readonly NeedsYouRow[];
  selectedKeys: ReadonlySet<string>;
  incidents: readonly IncidentRecord[];
  onSelectionClear(): void;
  updateStatusFn?: typeof updateIncidentStatus;
  copyFn?: typeof copyToClipboard;
}) {
  const [pending, setPending] = useState<BulkCloseAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const prompt = buildPosthogAlertTriagePrompt(incidents);
  const promptEmpty = prompt === POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY;
  const eligible = eligiblePosthogIncidents(rows, selectedKeys);
  const selectionCount = selectedKeys.size;

  const runBulk = async (action: BulkCloseAction) => {
    setBusy(true);
    setMessage(null);
    const status = action === "suppress" ? "dismissed" : "resolved";
    let ok = 0;
    let fail = 0;
    for (const incident of eligible) {
      try {
        await updateStatusFn(incident.id, status);
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setBusy(false);
    setPending(null);
    onSelectionClear();
    setMessage({
      tone: fail > 0 ? "error" : "ok",
      text:
        fail > 0
          ? `${ok} updated, ${fail} failed.`
          : action === "suppress"
            ? `Suppressed ${ok} PostHog alert${ok === 1 ? "" : "s"}.`
            : `Resolved ${ok} PostHog alert${ok === 1 ? "" : "s"}.`,
    });
  };

  const onCopy = async () => {
    setMessage(null);
    const copied = await copyFn(prompt);
    setMessage(
      copied
        ? { tone: "ok", text: "Triage prompt copied." }
        : { tone: "error", text: "Could not copy the triage prompt." },
    );
  };

  const onBulkClick = (action: BulkCloseAction) => {
    setMessage(null);
    if (eligible.length === 0) {
      setMessage({
        tone: "error",
        text: "Select at least one PostHog alert incident.",
      });
      return;
    }
    setPending(action);
  };

  return (
    <Box px={12} py={8} style={{ borderBottom: "0.5px solid var(--color-rule)" }}>
      <Group gap="xs" wrap="wrap" align="center">
        <Button
          type="button"
          variant="default"
          size="compact-sm"
          disabled={promptEmpty}
          onClick={() => void onCopy()}
        >
          Copy agent triage prompt
        </Button>
        {selectionCount > 0 ? (
          <>
            <Text size="sm" c="var(--color-ink-muted)">
              {selectionCount} selected
            </Text>
            <Button
              type="button"
              variant="default"
              size="compact-sm"
              disabled={busy}
              onClick={() => onBulkClick("suppress")}
            >
              Suppress…
            </Button>
            <Button
              type="button"
              variant="default"
              size="compact-sm"
              disabled={busy}
              onClick={() => onBulkClick("resolve")}
            >
              Resolve…
            </Button>
          </>
        ) : null}
      </Group>
      {message ? (
        <Alert
          mt={8}
          color={message.tone === "error" ? "halt" : "trail"}
          role={message.tone === "error" ? "alert" : "status"}
          py={6}
        >
          {message.text}
        </Alert>
      ) : null}
      <AdminConfirm
        opened={pending === "suppress"}
        title="Suppress selected PostHog alerts?"
        consequence={`Suppress ${eligible.length} issue${eligible.length === 1 ? "" : "s"} in PostHog and dismiss ${eligible.length === 1 ? "it" : "them"} on the desk.`}
        confirmLabel="Suppress"
        busyLabel="Suppressing…"
        destructive
        onConfirm={() => runBulk("suppress")}
        onClose={() => setPending(null)}
      />
      <AdminConfirm
        opened={pending === "resolve"}
        title="Resolve selected PostHog alerts?"
        consequence={`Mark ${eligible.length} issue${eligible.length === 1 ? "" : "s"} resolved in PostHog and on the desk. Recurrence can reopen.`}
        confirmLabel="Resolve"
        busyLabel="Resolving…"
        onConfirm={() => runBulk("resolve")}
        onClose={() => setPending(null)}
      />
    </Box>
  );
}
