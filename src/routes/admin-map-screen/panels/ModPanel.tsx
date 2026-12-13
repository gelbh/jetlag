import { Divider, Paper, Stack, Text } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { ModDangerZone } from "@/components/admin/ops/ModDangerZone";
import type { BoardOpPreview } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import type { HidingZoneRecord } from "@/domain/session/hiding/hidingZone";
import type { SessionNoticeDraft } from "@/domain/session/opsNotice";
import { AdminBoardPanel } from "../../../components/admin/ops/AdminBoardPanel";
import { AdminNoticeComposer } from "../../../components/admin/ops/AdminNoticeComposer";
import type { ModerationAction } from "../useModerationConfirm";

const RECEIPT_MS = 8000;

interface ModPanelProps {
  sessionId: string;
  liveAnnotations: readonly AnnotationRecord[];
  hidingZones: readonly HidingZoneRecord[];
  pendingBoardOp: BoardOpPreview | null;
  onBoardPreview: (op: BoardOpPreview) => void;
  onClearBoardPreview: () => void;
  noticeDraft: SessionNoticeDraft | null;
  onNoticeDraftChange: (draft: SessionNoticeDraft | null) => void;
  moderationBusy: boolean;
  onModerationAction: (action: ModerationAction) => void;
}

export function ModPanel({
  sessionId,
  liveAnnotations,
  hidingZones,
  pendingBoardOp,
  onBoardPreview,
  onClearBoardPreview,
  noticeDraft,
  onNoticeDraftChange,
  moderationBusy,
  onModerationAction,
}: ModPanelProps) {
  const [receipt, setReceipt] = useState<string | null>(null);

  const confirmedHide = useMemo(() => {
    const zone = hidingZones.find((entry) => entry.status === "confirmed");
    return zone?.center ?? null;
  }, [hidingZones]);

  useEffect(() => {
    if (pendingBoardOp != null) {
      setReceipt(null);
    }
  }, [pendingBoardOp]);

  useEffect(() => {
    if (receipt == null) return;
    const timer = window.setTimeout(() => setReceipt(null), RECEIPT_MS);
    return () => window.clearTimeout(timer);
  }, [receipt]);

  return (
    <Stack gap="md" data-testid="mod-panel">
      <Paper withBorder p="sm" radius="sm" style={{ borderColor: "var(--color-rule)" }}>
        <AdminBoardPanel
          sessionId={sessionId}
          liveAnnotations={liveAnnotations}
          confirmedHide={confirmedHide}
          pendingOp={pendingBoardOp}
          onPreview={onBoardPreview}
          onClearPreview={onClearBoardPreview}
          onExecuted={setReceipt}
        />
      </Paper>
      <Divider />
      <Paper withBorder p="sm" radius="sm" style={{ borderColor: "var(--color-rule)" }}>
        <AdminNoticeComposer
          sessionId={sessionId}
          draft={noticeDraft}
          onDraftChange={onNoticeDraftChange}
        />
      </Paper>
      {receipt ? (
        <Text size="sm" c="trail" role="status" data-testid="mod-receipt">
          Done: {receipt}
        </Text>
      ) : null}
      <Divider />
      <ModDangerZone busy={moderationBusy} onAction={onModerationAction} />
    </Stack>
  );
}
