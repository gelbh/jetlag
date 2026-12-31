import { Box, Button, Group, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { UndoBoardOpPreview } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import { adminUndoSessionOp } from "@/services/admin/adminBoardOps";
import { type AdminSessionOp, adminListSessionOps } from "@/services/admin/adminSessionOps";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON } from "../shared/adminSurface";
import { ModCommitShelf } from "./ModCommitShelf";

const ACTION_VERBS: Record<string, string> = {
  softDeleteAnnotation: "Soft-deleted",
  softDeleteAnnotations: "Soft-deleted",
  restoreAnnotation: "Restored",
  restoreAnnotations: "Restored",
  recomputeThermometerFromHide: "Recomputed",
  publish: "Published notice",
  end: "Ended session",
  resetBoard: "Reset board",
  cleanupCode: "Cleaned up code",
  undo: "Undid",
};

function actionVerb(action: string): string {
  return ACTION_VERBS[action] ?? action;
}

function targetSummary(op: AdminSessionOp): string {
  const summary = op.summary?.trim();
  if (summary) return summary;
  const ids = op.annotationIds?.filter((id) => id.trim().length > 0) ?? [];
  if (ids.length > 0) {
    const shown = ids.slice(0, 3).join(", ");
    return ids.length > 3 ? `${shown} +${ids.length - 3}` : shown;
  }
  const noticeId = op.noticeId?.trim();
  if (noticeId) return noticeId;
  return op.kind;
}

function formatOpTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface AdminOpsHistoryProps {
  sessionId: string;
  liveAnnotations: readonly AnnotationRecord[];
  pendingUndo: UndoBoardOpPreview | null;
  onPreview: (op: UndoBoardOpPreview) => void;
  onClearPreview: () => void;
  onUndone: (summary: string) => void;
  reloadToken?: number;
}

function undoBlockedReason(op: AdminSessionOp, liveIds: ReadonlySet<string>): string | null {
  if (op.undoState === "stale") return op.undoBlockedReason ?? "Cannot undo.";
  if ((op.before ?? []).some((entry) => !liveIds.has(entry.id))) return "Not loaded on the map.";
  return null;
}

export function AdminOpsHistory({
  sessionId,
  liveAnnotations,
  pendingUndo,
  onPreview,
  onClearPreview,
  onUndone,
  reloadToken = 0,
}: AdminOpsHistoryProps) {
  const [ops, setOps] = useState<AdminSessionOp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [manualReload, setManualReload] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const loadedSessionIdRef = useRef(sessionId);
  const liveIds = new Set(liveAnnotations.map((annotation) => annotation.id));
  const pendingUndoListed = pendingUndo != null && ops.some((op) => op.id === pendingUndo.opId);

  useEffect(() => {
    let cancelled = false;
    if (loadedSessionIdRef.current !== sessionId) {
      loadedSessionIdRef.current = sessionId;
      setOps([]);
    }
    setLoading(true);
    setLoadError(null);
    adminListSessionOps(sessionId)
      .then((next) => {
        if (cancelled) return;
        setOps(next);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Could not load interventions.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, manualReload, reloadToken]);

  useEffect(() => {
    if (loading || pendingUndo == null || ops.length === 0) return;
    const listed = ops.find((op) => op.id === pendingUndo.opId);
    if (!listed) return;
    if (listed.undoState !== "available" || listed.undoState === "undone") {
      onClearPreview();
    }
  }, [loading, ops, pendingUndo, onClearPreview]);

  return (
    <Stack gap="sm" data-testid="admin-ops-history">
      <Group justify="flex-end">
        <Button
          size="compact-sm"
          variant="default"
          loading={loading}
          aria-label="Refresh interventions"
          onClick={() => setManualReload((value) => value + 1)}
          styles={{ root: DESK_RAISED_BUTTON }}
        >
          Refresh
        </Button>
      </Group>

      {loadError ? (
        <Text size="sm" c="halt" role="alert">
          {loadError}
        </Text>
      ) : null}

      {loading && ops.length === 0 && !loadError ? (
        <AdminEmptyState title="Loading…" body="Fetching recent interventions." />
      ) : ops.length === 0 && !loadError ? (
        <AdminEmptyState
          title="No interventions logged yet."
          body="Board, notice, and moderation actions show up here."
        />
      ) : ops.length > 0 ? (
        <Box
          style={{
            border: DESK_HAIRLINE,
            borderRadius: 12,
            overflow: "hidden",
            background: "var(--color-canvas)",
          }}
        >
          {ops.map((op, index) => (
            <Box
              key={op.id}
              style={{
                padding: "12px 14px",
                borderTop: index === 0 ? undefined : DESK_HAIRLINE,
              }}
            >
              <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
                <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                  <Text size="sm" fw={600}>
                    {actionVerb(op.action)}
                  </Text>
                  <Text size="sm" style={{ color: "var(--color-ink)" }}>
                    {targetSummary(op)}
                  </Text>
                  {op.byUid ? (
                    <Text size="xs" c="dimmed" title={op.byUid}>
                      {op.byUid.slice(0, 8)}
                    </Text>
                  ) : null}
                  {op.undoState === "undone" ? (
                    <Text size="xs" c="dimmed">
                      Undone
                    </Text>
                  ) : null}
                  {op.undoState === "available" || op.undoState === "stale" ? (
                    <Group gap="xs">
                      <Button
                        size="compact-xs"
                        variant="default"
                        disabled={undoBlockedReason(op, liveIds) != null}
                        onClick={() =>
                          onPreview({
                            action: "undoSessionOp",
                            opId: op.id,
                            annotationIds: (op.before ?? []).map((entry) => entry.id),
                            before: op.before ?? [],
                          })
                        }
                        styles={{ root: DESK_RAISED_BUTTON }}
                      >
                        Undo
                      </Button>
                      {undoBlockedReason(op, liveIds) ? (
                        <Text size="xs" c="dimmed">
                          {undoBlockedReason(op, liveIds)}
                        </Text>
                      ) : null}
                    </Group>
                  ) : null}
                </Stack>
                <Text
                  component="time"
                  dateTime={op.at}
                  size="xs"
                  c="dimmed"
                  style={{ flex: "none" }}
                >
                  {formatOpTime(op.at)}
                </Text>
              </Group>
              {pendingUndo?.opId === op.id ? (
                <ModCommitShelf
                  statusText="Undo preview - not saved"
                  onExecute={() => setConfirmOpen(true)}
                  onCancel={() => onClearPreview()}
                />
              ) : null}
            </Box>
          ))}
        </Box>
      ) : null}

      {pendingUndo && !pendingUndoListed && !(loading && ops.length === 0) ? (
        <ModCommitShelf
          statusText="Undo preview - not saved"
          onExecute={() => setConfirmOpen(true)}
          onCancel={() => onClearPreview()}
        />
      ) : null}
      <AdminConfirm
        opened={confirmOpen && pendingUndo != null}
        title="Undo this board action?"
        consequence={`Put ${pendingUndo?.annotationIds.length ?? 0} annotation(s) back to how they were before.`}
        confirmLabel="Undo action"
        onClose={() => setConfirmOpen(false)}
        onConfirm={async () => {
          if (!pendingUndo) return;
          await adminUndoSessionOp(sessionId, pendingUndo.opId);
          onClearPreview();
          onUndone("Undid board action");
        }}
      />
    </Stack>
  );
}
