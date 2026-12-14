import { Box, Button, Checkbox, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type BoardOpPreview, BULK_BOARD_OP_CAP } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import {
  type AdminBoardAnnotationSummary,
  adminBulkSessionBoardOps,
  adminListBoardAnnotations,
  adminSessionBoardOps,
} from "@/services/admin/adminBoardOps";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminSegmented } from "../shared/AdminSegmented";
import {
  DESK_HAIRLINE,
  DESK_RAISED_BUTTON,
  DESK_SELECTED_BG,
  DESK_SELECTED_RING,
} from "../shared/adminSurface";
import { StatusMark } from "../shared/StatusMark";
import { ModCommitShelf } from "./ModCommitShelf";

interface AdminBoardPanelProps {
  sessionId: string;
  sessionCode?: string | null;
  liveAnnotations: readonly AnnotationRecord[];
  confirmedHide: { lat: number; lng: number } | null;
  pendingOp: BoardOpPreview | null;
  onPreview: (op: BoardOpPreview) => void;
  onClearPreview: () => void;
  onExecuted?: (summary: string) => void;
  embedded?: boolean;
}

type StatusFilter = "all" | "active" | "deleted";

function confirmCopy(op: BoardOpPreview, sessionCode: string | null | undefined) {
  const code = sessionCode?.trim() || "this session";
  switch (op.action) {
    case "softDeleteAnnotation":
      return {
        title: "Soft-delete this annotation?",
        consequence: `Mark ${op.annotationId} deleted on the board. Players lose its shade until restored.`,
        confirmLabel: "Soft-delete",
      };
    case "restoreAnnotation":
      return {
        title: "Restore this annotation?",
        consequence: `Bring ${op.annotationId} back to active on the board.`,
        confirmLabel: "Restore",
      };
    case "recomputeThermometerFromHide":
      return {
        title: "Recompute thermometer from hide?",
        consequence: `Rewrite hotter/colder for ${op.annotationId} from the confirmed hide center.`,
        confirmLabel: "Recompute",
      };
    case "softDeleteAnnotations": {
      const count = op.annotationIds.length;
      return {
        title: `Soft-delete ${count} annotations?`,
        consequence: `Mark ${count} annotations deleted on ${code}. Players lose their shade until restored.`,
        confirmLabel: "Soft-delete",
      };
    }
    case "restoreAnnotations": {
      const count = op.annotationIds.length;
      return {
        title: `Restore ${count} annotations?`,
        consequence: `Bring ${count} annotations back to active on ${code}.`,
        confirmLabel: "Restore",
      };
    }
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
}

function pendingIdsFor(op: BoardOpPreview | null): readonly string[] {
  if (!op) return [];
  if (op.action === "softDeleteAnnotations" || op.action === "restoreAnnotations") {
    return op.annotationIds;
  }
  return [op.annotationId];
}

function statusTone(status: string): "ok" | "mispunch" | "neutral" {
  if (status === "active") return "ok";
  if (status === "deleted") return "mispunch";
  return "neutral";
}

function TypeChip({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <UnstyledButton
      type="button"
      aria-pressed={checked}
      onClick={onChange}
      style={{
        ...DESK_RAISED_BUTTON,
        height: 28,
        padding: "0 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        background: checked ? DESK_SELECTED_BG : DESK_RAISED_BUTTON.background,
        boxShadow: checked ? DESK_SELECTED_RING : undefined,
        color: "var(--color-ink)",
      }}
    >
      {label}
    </UnstyledButton>
  );
}

export function AdminBoardPanel({
  sessionId,
  sessionCode = null,
  liveAnnotations,
  confirmedHide,
  pendingOp,
  onPreview,
  onClearPreview,
  onExecuted,
  embedded = false,
}: AdminBoardPanelProps) {
  const [rows, setRows] = useState<AdminBoardAnnotationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [executeOpen, setExecuteOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setRows(await adminListBoardAnnotations(sessionId));
      setLoading(false);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load annotations.");
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const types = useMemo(() => {
    const set = new Set(rows.map((row) => row.type));
    return [...set].sort();
  }, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (typeFilter != null && row.type !== typeFilter) return false;
      return true;
    });
  }, [rows, statusFilter, typeFilter]);

  const selectedRows = rows.filter((row) => selectedIds.includes(row.id));
  const selectionCount = selectedRows.length;
  const withinCap = selectionCount > 0 && selectionCount <= BULK_BOARD_OP_CAP;
  const canBulkDelete = withinCap && selectedRows.every((row) => row.status === "active");
  const canBulkRestore = withinCap && selectedRows.every((row) => row.status === "deleted");
  const pendingIds = pendingIdsFor(pendingOp);

  const toggleSelected = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const previewSoftDelete = (annotationId: string) => {
    onPreview({ action: "softDeleteAnnotation", annotationId });
  };

  const previewRestore = (annotationId: string) => {
    onPreview({ action: "restoreAnnotation", annotationId });
  };

  const previewRecompute = (annotationId: string) => {
    if (!confirmedHide) return;
    onPreview({
      action: "recomputeThermometerFromHide",
      annotationId,
      hide: confirmedHide,
    });
  };

  const previewBulkDelete = () => {
    if (!canBulkDelete) return;
    onPreview({
      action: "softDeleteAnnotations",
      annotationIds: selectedRows.map((row) => row.id),
    });
  };

  const previewBulkRestore = () => {
    if (!canBulkRestore) return;
    onPreview({
      action: "restoreAnnotations",
      annotationIds: selectedRows.map((row) => row.id),
    });
  };

  const copy = pendingOp ? confirmCopy(pendingOp, sessionCode) : null;

  return (
    <Stack gap="sm" data-testid="admin-board-panel">
      <Group justify="space-between" align="center" wrap="nowrap">
        {embedded ? (
          <Text size="xs" c="dimmed" style={{ flex: 1 }}>
            Preview on the map, then Execute to save.
          </Text>
        ) : (
          <Text size="sm" fw={600}>
            Board interventions
          </Text>
        )}
        <Button
          size="compact-sm"
          variant="default"
          loading={loading}
          onClick={() => void refresh()}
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

      <AdminSegmented
        aria-label="Annotation status"
        value={statusFilter}
        onChange={(value) => setStatusFilter((value as StatusFilter) || "all")}
        data={[
          { value: "all", label: "All" },
          { value: "active", label: "Active" },
          { value: "deleted", label: "Deleted" },
        ]}
      />

      {types.length > 0 ? (
        <Group gap={6}>
          <TypeChip
            label="Any type"
            checked={typeFilter == null}
            onChange={() => setTypeFilter(null)}
          />
          {types.map((type) => (
            <TypeChip
              key={type}
              label={type}
              checked={typeFilter === type}
              onChange={() => setTypeFilter(typeFilter === type ? null : type)}
            />
          ))}
        </Group>
      ) : null}

      {filteredRows.length === 0 ? (
        <AdminEmptyState
          title={
            loading ? "Loading…" : rows.length === 0 ? "No annotations" : "No matching annotations"
          }
          body={
            loading
              ? "Fetching board annotations."
              : rows.length === 0
                ? "Nothing on the board yet."
                : "No rows match these filters."
          }
        />
      ) : (
        <Box
          style={{
            border: DESK_HAIRLINE,
            borderRadius: 12,
            overflow: "hidden",
            background: "var(--color-canvas)",
          }}
        >
          {filteredRows.map((row, index) => {
            const inStore = liveAnnotations.some((annotation) => annotation.id === row.id);
            const canRecompute = row.type === "thermometer" && confirmedHide != null && inStore;
            const pendingHere = pendingIds.includes(row.id);
            return (
              <Box
                key={row.id}
                style={{
                  padding: "12px 14px",
                  borderTop: index === 0 ? undefined : DESK_HAIRLINE,
                  background: pendingHere ? DESK_SELECTED_BG : undefined,
                  boxShadow: pendingHere ? DESK_SELECTED_RING : undefined,
                }}
              >
                <Group justify="space-between" align="flex-start" gap="sm" wrap="wrap">
                  <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                    <Group gap={8} wrap="nowrap">
                      <Checkbox
                        size="xs"
                        aria-label={`Select ${row.id}`}
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleSelected(row.id)}
                      />
                      <Text size="sm" fw={600} style={{ color: "var(--color-ink)" }}>
                        {row.type}
                      </Text>
                      <StatusMark tone={statusTone(row.status)} label={row.status} />
                    </Group>
                    <Text size="xs" c="dimmed">
                      {row.answerSummary ?? "-"}
                    </Text>
                  </Stack>
                  <Group gap={4} wrap="wrap">
                    {row.status !== "deleted" ? (
                      <Button
                        size="compact-xs"
                        variant="default"
                        onClick={() => previewSoftDelete(row.id)}
                        styles={{ root: DESK_RAISED_BUTTON }}
                      >
                        Preview delete
                      </Button>
                    ) : (
                      <Button
                        size="compact-xs"
                        variant="default"
                        onClick={() => previewRestore(row.id)}
                        styles={{ root: DESK_RAISED_BUTTON }}
                      >
                        Preview restore
                      </Button>
                    )}
                    {row.type === "thermometer" ? (
                      <Button
                        size="compact-xs"
                        variant="default"
                        disabled={!canRecompute}
                        onClick={() => previewRecompute(row.id)}
                        styles={{ root: DESK_RAISED_BUTTON }}
                      >
                        Preview recompute
                      </Button>
                    ) : null}
                  </Group>
                </Group>
              </Box>
            );
          })}
        </Box>
      )}

      {selectionCount > 0 ? (
        <Group gap="xs" data-testid="admin-board-bulk-bar">
          <Button
            size="compact-sm"
            variant="default"
            disabled={!canBulkDelete}
            onClick={previewBulkDelete}
            styles={{ root: DESK_RAISED_BUTTON }}
          >
            Preview delete {selectionCount}
          </Button>
          <Button
            size="compact-sm"
            variant="default"
            disabled={!canBulkRestore}
            onClick={previewBulkRestore}
            styles={{ root: DESK_RAISED_BUTTON }}
          >
            Preview restore {selectionCount}
          </Button>
        </Group>
      ) : null}

      {pendingOp ? (
        <ModCommitShelf
          statusText="Preview - not saved"
          onExecute={() => setExecuteOpen(true)}
          onCancel={onClearPreview}
        />
      ) : embedded ? null : (
        <Text size="sm" c="dimmed">
          Preview a row action, check the map, then Execute to save.
        </Text>
      )}

      <AdminConfirm
        opened={executeOpen && pendingOp != null}
        title={copy?.title ?? ""}
        consequence={copy?.consequence ?? ""}
        confirmLabel={copy?.confirmLabel ?? "Execute"}
        destructive={
          pendingOp?.action === "softDeleteAnnotation" ||
          pendingOp?.action === "softDeleteAnnotations"
        }
        onClose={() => setExecuteOpen(false)}
        onConfirm={async () => {
          if (!pendingOp) return;
          if (
            pendingOp.action === "softDeleteAnnotations" ||
            pendingOp.action === "restoreAnnotations"
          ) {
            const annotationIds = [...pendingOp.annotationIds];
            await adminBulkSessionBoardOps(sessionId, pendingOp.action, annotationIds);
            onExecuted?.(`${pendingOp.action} · ${annotationIds.length}`);
          } else {
            await adminSessionBoardOps(sessionId, pendingOp.action, pendingOp.annotationId);
            onExecuted?.(`${pendingOp.action} · ${pendingOp.annotationId}`);
          }
          onClearPreview();
          setSelectedIds([]);
          await refresh();
        }}
      />
    </Stack>
  );
}
