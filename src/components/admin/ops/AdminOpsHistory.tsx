import { Box, Button, Group, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { type AdminSessionOp, adminListSessionOps } from "@/services/admin/adminSessionOps";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { DESK_HAIRLINE, DESK_RAISED_BUTTON } from "../shared/adminSurface";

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

export function AdminOpsHistory({ sessionId }: { sessionId: string }) {
  const [ops, setOps] = useState<AdminSessionOp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const loadedSessionIdRef = useRef(sessionId);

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
  }, [sessionId, reloadToken]);

  return (
    <Stack gap="sm" data-testid="admin-ops-history">
      <Group justify="flex-end">
        <Button
          size="compact-sm"
          variant="default"
          loading={loading}
          aria-label="Refresh interventions"
          onClick={() => setReloadToken((value) => value + 1)}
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
            </Box>
          ))}
        </Box>
      ) : null}
    </Stack>
  );
}
