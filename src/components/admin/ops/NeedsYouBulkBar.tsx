import { Alert, Box, Button, Group } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { IncidentRecord } from "@/domain/incident/incidentTypes";
import {
  buildPosthogAlertTriagePrompt,
  POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY,
} from "@/domain/incident/posthogAlertTriagePrompt";
import { copyToClipboard } from "@/platform/copyToClipboard";
import { updateIncidentStatus } from "@/services/incident/incidentApi";
import { AdminConfirm } from "../shared/AdminConfirm";
import { DESK_HAIRLINE, RAISED_BG } from "../shared/adminSurface";
import type { NeedsYouRow } from "../table/needsYouRows";

const ACTION_BTN = {
  h: 32,
  fz: 13,
  radius: 12,
  size: "compact-sm" as const,
};

export type BulkCloseAction = "suppress" | "resolve";

function visiblePosthogIncidents(rows: readonly NeedsYouRow[]): IncidentRecord[] {
  return rows.flatMap((row) => {
    if (row.kind !== "incident" || !row.incident?.posthogIssue || !row.open) {
      return [];
    }
    return [row.incident];
  });
}

function actionablePosthogIncidents(
  rows: readonly NeedsYouRow[],
  keys: ReadonlySet<string>,
): IncidentRecord[] {
  return rows.flatMap((row) => {
    if (!keys.has(row.key) || row.kind !== "incident" || !row.open || !row.incident?.posthogIssue) {
      return [];
    }
    return [row.incident];
  });
}

export function NeedsYouCopyTriageButton({
  rows,
  copyFn = copyToClipboard,
}: {
  rows: readonly NeedsYouRow[];
  copyFn?: typeof copyToClipboard;
}) {
  const [feedback, setFeedback] = useState<"idle" | "ok" | "error">("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const promptCorpus = visiblePosthogIncidents(rows);
  const prompt = buildPosthogAlertTriagePrompt(promptCorpus);
  const promptEmpty = prompt === POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY;

  const onCopy = async () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    const copied = await copyFn(prompt);
    setFeedback(copied ? "ok" : "error");
    resetTimer.current = setTimeout(() => setFeedback("idle"), 1600);
  };

  const label =
    feedback === "ok" ? "Copied" : feedback === "error" ? "Copy failed" : "Copy triage prompt";

  return (
    <Button
      type="button"
      variant="default"
      size="compact-sm"
      h={32}
      fz={13}
      radius={12}
      disabled={promptEmpty}
      aria-label="Copy agent triage prompt"
      title={
        promptEmpty
          ? "No open PostHog alerts in this list"
          : `Copy triage prompt for ${promptCorpus.length} open PostHog alert${promptCorpus.length === 1 ? "" : "s"}`
      }
      onClick={() => void onCopy()}
      style={{ background: RAISED_BG, color: "var(--color-ink)" }}
    >
      {label}
    </Button>
  );
}

export function NeedsYouBulkBar({
  rows,
  selectedKeys,
  onSelectionChange,
  updateStatusFn = updateIncidentStatus,
}: {
  rows: readonly NeedsYouRow[];
  selectedKeys: ReadonlySet<string>;
  onSelectionChange(next: Set<string>): void;
  updateStatusFn?: typeof updateIncidentStatus;
}) {
  const [pending, setPending] = useState<BulkCloseAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const aliveRef = useRef(true);
  const opRef = useRef(0);

  const actionable = actionablePosthogIncidents(rows, selectedKeys);
  const selectionCount = actionable.length;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      opRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (selectionCount === 0 && pending) {
      setPending(null);
    }
  }, [selectionCount, pending]);

  const runBulk = async (action: BulkCloseAction) => {
    const op = ++opRef.current;
    setBusy(true);
    setMessage(null);
    const status = action === "suppress" ? "dismissed" : "resolved";
    let ok = 0;
    let fail = 0;
    const failedKeys = new Set<string>();
    for (const incident of actionable) {
      try {
        await updateStatusFn(incident.id, status);
        ok += 1;
      } catch {
        fail += 1;
        failedKeys.add(`incident:${incident.id}`);
      }
    }
    if (!aliveRef.current || op !== opRef.current) {
      return;
    }
    setBusy(false);
    setPending(null);
    onSelectionChange(failedKeys);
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

  const onBulkClick = (action: BulkCloseAction) => {
    setMessage(null);
    if (actionable.length === 0) {
      setMessage({
        tone: "error",
        text: "Select at least one PostHog alert incident.",
      });
      return;
    }
    setPending(action);
  };

  if (selectionCount === 0 && !message && !busy) {
    return null;
  }

  return (
    <Box
      role="toolbar"
      aria-label="Selection actions"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "10px 14px",
        borderBottom: DESK_HAIRLINE,
        background:
          selectionCount > 0
            ? "color-mix(in oklch, var(--color-flag-soft) 70%, var(--color-canvas))"
            : undefined,
      }}
    >
      {selectionCount > 0 ? (
        <Group gap={10} wrap="wrap" align="center" justify="space-between">
          <Group gap={10} wrap="wrap" align="center">
            <Box
              component="span"
              style={{
                display: "inline-flex",
                alignItems: "center",
                height: 28,
                padding: "0 10px",
                borderRadius: 14,
                border: DESK_HAIRLINE,
                background: "var(--color-surface-deep)",
                color: "var(--color-ink)",
                fontSize: 13,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                whiteSpace: "nowrap",
              }}
            >
              {selectionCount} selected
            </Box>
            <Box
              aria-hidden
              style={{
                width: 1,
                height: 20,
                background: "color-mix(in oklch, var(--color-rule) 80%, transparent)",
              }}
            />
            <Button
              type="button"
              variant="filled"
              color="flag"
              disabled={busy}
              onClick={() => onBulkClick("suppress")}
              {...ACTION_BTN}
            >
              Suppress…
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={busy}
              onClick={() => onBulkClick("resolve")}
              {...ACTION_BTN}
              style={{ background: RAISED_BG, color: "var(--color-ink)" }}
            >
              Resolve…
            </Button>
          </Group>
          <Button
            type="button"
            variant="subtle"
            color="gray"
            disabled={busy}
            onClick={() => {
              setMessage(null);
              onSelectionChange(new Set());
            }}
            {...ACTION_BTN}
            style={{ color: "var(--color-ink-secondary)" }}
          >
            Clear
          </Button>
        </Group>
      ) : null}
      {message ? (
        <Alert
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
        consequence={`Suppress ${actionable.length} issue${actionable.length === 1 ? "" : "s"} in PostHog and dismiss ${actionable.length === 1 ? "it" : "them"} on the desk.`}
        confirmLabel="Suppress"
        busyLabel="Suppressing…"
        destructive
        onConfirm={() => runBulk("suppress")}
        onClose={() => setPending(null)}
      />
      <AdminConfirm
        opened={pending === "resolve"}
        title="Resolve selected PostHog alerts?"
        consequence={`Mark ${actionable.length} issue${actionable.length === 1 ? "" : "s"} resolved in PostHog and on the desk. Recurrence can reopen.`}
        confirmLabel="Resolve"
        busyLabel="Resolving…"
        onConfirm={() => runBulk("resolve")}
        onClose={() => setPending(null)}
      />
    </Box>
  );
}
