import { Button, Chip, Group, Paper, Stack, Text } from "@mantine/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { BoardOpPreview } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import {
  type AdminBoardAnnotationSummary,
  adminListBoardAnnotations,
  adminSessionBoardOps,
} from "@/services/admin/adminBoardOps";
import { AdminConfirm } from "../shared/AdminConfirm";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { StatusMark } from "../shared/StatusMark";
import { ModCommitShelf } from "./ModCommitShelf";

interface AdminBoardPanelProps {
  sessionId: string;
  liveAnnotations: readonly AnnotationRecord[];
  confirmedHide: { lat: number; lng: number } | null;
  pendingOp: BoardOpPreview | null;
  onPreview: (op: BoardOpPreview) => void;
  onClearPreview: () => void;
  onExecuted?: (summary: string) => void;
}

type StatusFilter = "all" | "active" | "deleted";

function confirmCopy(action: BoardOpPreview["action"], annotationId: string) {
  switch (action) {
    case "softDeleteAnnotation":
      return {
        title: "Soft-delete this annotation?",
        consequence: `Mark ${annotationId} deleted on the board. Players lose its shade until restored.`,
        confirmLabel: "Soft-delete",
      };
    case "restoreAnnotation":
      return {
        title: "Restore this annotation?",
        consequence: `Bring ${annotationId} back to active on the board.`,
        confirmLabel: "Restore",
      };
    case "recomputeThermometerFromHide":
      return {
        title: "Recompute thermometer from hide?",
        consequence: `Rewrite hotter/colder for ${annotationId} from the confirmed hide center.`,
        confirmLabel: "Recompute",
      };
  }
}

function statusTone(status: string): "ok" | "mispunch" | "neutral" {
  if (status === "active") return "ok";
  if (status === "deleted") return "mispunch";
  return "neutral";
}

export function AdminBoardPanel({
  sessionId,
  liveAnnotations,
  confirmedHide,
  pendingOp,
  onPreview,
  onClearPreview,
  onExecuted,
}: AdminBoardPanelProps) {
  const [rows, setRows] = useState<AdminBoardAnnotationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [executeOpen, setExecuteOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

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

  const copy = pendingOp ? confirmCopy(pendingOp.action, pendingOp.annotationId) : null;

  return (
    <Stack gap="sm" data-testid="admin-board-panel">
      <Group justify="space-between" align="center">
        <Text size="sm" fw={600}>
          Board interventions
        </Text>
        <Button size="xs" variant="default" loading={loading} onClick={() => void refresh()}>
          Refresh
        </Button>
      </Group>

      {loadError ? (
        <Text size="sm" c="halt" role="alert">
          {loadError}
        </Text>
      ) : null}

      <Chip.Group
        multiple={false}
        value={statusFilter}
        onChange={(value) => setStatusFilter((value as StatusFilter) || "all")}
      >
        <Group gap={6}>
          <Chip value="all" size="xs">
            All
          </Chip>
          <Chip value="active" size="xs">
            Active
          </Chip>
          <Chip value="deleted" size="xs">
            Deleted
          </Chip>
        </Group>
      </Chip.Group>

      {types.length > 0 ? (
        <Group gap={6}>
          <Chip
            size="xs"
            checked={typeFilter == null}
            onChange={() => setTypeFilter(null)}
            variant="outline"
          >
            Any type
          </Chip>
          {types.map((type) => (
            <Chip
              key={type}
              size="xs"
              checked={typeFilter === type}
              onChange={() => setTypeFilter(typeFilter === type ? null : type)}
              variant="outline"
            >
              {type}
            </Chip>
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
        <Stack gap="xs">
          {filteredRows.map((row) => {
            const inStore = liveAnnotations.some((annotation) => annotation.id === row.id);
            const canRecompute = row.type === "thermometer" && confirmedHide != null && inStore;
            return (
              <Paper
                key={row.id}
                withBorder
                p="xs"
                radius="sm"
                style={{ borderColor: "var(--color-rule)" }}
              >
                <Group justify="space-between" align="flex-start" gap="sm" wrap="wrap">
                  <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                    <Text size="sm" fw={600}>
                      {row.type}
                    </Text>
                    <StatusMark tone={statusTone(row.status)} label={row.status} />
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
                      >
                        Preview delete
                      </Button>
                    ) : (
                      <Button
                        size="compact-xs"
                        variant="default"
                        onClick={() => previewRestore(row.id)}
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
                      >
                        Preview recompute
                      </Button>
                    ) : null}
                  </Group>
                </Group>
              </Paper>
            );
          })}
        </Stack>
      )}

      {pendingOp ? (
        <ModCommitShelf
          statusText="Preview - not saved"
          onExecute={() => setExecuteOpen(true)}
          onCancel={onClearPreview}
        />
      ) : (
        <Text size="sm" c="dimmed">
          Preview a row action, check the map, then Execute to save.
        </Text>
      )}

      <AdminConfirm
        opened={executeOpen && pendingOp != null}
        title={copy?.title ?? ""}
        consequence={copy?.consequence ?? ""}
        confirmLabel={copy?.confirmLabel ?? "Execute"}
        destructive={pendingOp?.action === "softDeleteAnnotation"}
        onClose={() => setExecuteOpen(false)}
        onConfirm={async () => {
          if (!pendingOp) return;
          await adminSessionBoardOps(sessionId, pendingOp.action, pendingOp.annotationId);
          onExecuted?.(`${pendingOp.action} · ${pendingOp.annotationId}`);
          onClearPreview();
          await refresh();
        }}
      />
    </Stack>
  );
}
