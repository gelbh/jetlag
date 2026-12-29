import { Box, Stack } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { AdminOpsHistory } from "@/components/admin/ops/AdminOpsHistory";
import { ModDangerZone } from "@/components/admin/ops/ModDangerZone";
import { AdminRegion } from "@/components/admin/shared/AdminRegion";
import { AdminRegionPad } from "@/components/admin/shared/AdminRegionPad";
import { DESK_HAIRLINE } from "@/components/admin/shared/adminSurface";
import type { BoardOpPreview } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import type { HidingZoneRecord } from "@/domain/session/hiding/hidingZone";
import type { SessionNoticeDraft } from "@/domain/session/opsNotice";
import { AdminBoardPanel } from "../../../components/admin/ops/AdminBoardPanel";
import { AdminNoticeComposer } from "../../../components/admin/ops/AdminNoticeComposer";
import type { ModerationAction } from "../useModerationConfirm";

const RECEIPT_MS = 8000;

export type ModerationReceiptPulse = { text: string; key: number };

interface ModPanelProps {
  sessionId: string;
  sessionCode?: string | null;
  liveAnnotations: readonly AnnotationRecord[];
  hidingZones: readonly HidingZoneRecord[];
  pendingBoardOp: BoardOpPreview | null;
  onBoardPreview: (op: BoardOpPreview) => void;
  onClearBoardPreview: () => void;
  noticeDraft: SessionNoticeDraft | null;
  onNoticeDraftChange: (draft: SessionNoticeDraft | null) => void;
  moderationBusy: boolean;
  onModerationAction: (action: ModerationAction) => void;
  moderationReceipt?: ModerationReceiptPulse | null;
}

export function ModPanel({
  sessionId,
  sessionCode = null,
  liveAnnotations,
  hidingZones,
  pendingBoardOp,
  onBoardPreview,
  onClearBoardPreview,
  noticeDraft,
  onNoticeDraftChange,
  moderationBusy,
  onModerationAction,
  moderationReceipt = null,
}: ModPanelProps) {
  const [receipt, setReceipt] = useState<ModerationReceiptPulse | null>(null);
  const [historyReload, setHistoryReload] = useState(0);
  const [boardReload, setBoardReload] = useState(0);
  const pendingUndo = pendingBoardOp?.action === "undoSessionOp" ? pendingBoardOp : null;
  const bumpReceipt = (text: string) => setReceipt({ text, key: Date.now() });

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
    if (!moderationReceipt) return;
    setReceipt(moderationReceipt);
  }, [moderationReceipt]);

  useEffect(() => {
    if (receipt == null) return;
    const timer = window.setTimeout(() => setReceipt(null), RECEIPT_MS);
    return () => window.clearTimeout(timer);
  }, [receipt]);

  return (
    <Stack gap={12} data-testid="mod-panel">
      {receipt ? (
        <Box
          role="status"
          data-testid="mod-receipt"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 3,
            padding: "10px 14px",
            borderRadius: 12,
            border: DESK_HAIRLINE,
            background: "color-mix(in oklch, var(--color-trail) 18%, var(--color-canvas))",
            color: "var(--color-trail)",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Done: {receipt.text}
        </Box>
      ) : null}

      <AdminRegion title="Board interventions" scroll={false}>
        <AdminRegionPad>
          <AdminBoardPanel
            sessionId={sessionId}
            sessionCode={sessionCode}
            liveAnnotations={liveAnnotations}
            confirmedHide={confirmedHide}
            pendingOp={pendingBoardOp?.action === "undoSessionOp" ? null : pendingBoardOp}
            reloadToken={boardReload}
            onPreview={onBoardPreview}
            onClearPreview={onClearBoardPreview}
            onExecuted={(text) => {
              bumpReceipt(text);
              setHistoryReload((value) => value + 1);
            }}
            embedded
          />
        </AdminRegionPad>
      </AdminRegion>

      <AdminRegion title="Notice dispatch" scroll={false}>
        <AdminRegionPad>
          <AdminNoticeComposer
            sessionId={sessionId}
            draft={noticeDraft}
            onDraftChange={onNoticeDraftChange}
            onSent={bumpReceipt}
            embedded
          />
        </AdminRegionPad>
      </AdminRegion>

      <AdminRegion title="Recent interventions" scroll={false}>
        <AdminRegionPad>
          <AdminOpsHistory
            sessionId={sessionId}
            liveAnnotations={liveAnnotations}
            pendingUndo={pendingUndo}
            onPreview={onBoardPreview}
            onClearPreview={onClearBoardPreview}
            reloadToken={historyReload}
            onUndone={(text) => {
              bumpReceipt(text);
              setHistoryReload((value) => value + 1);
              setBoardReload((value) => value + 1);
            }}
          />
        </AdminRegionPad>
      </AdminRegion>

      <ModDangerZone busy={moderationBusy} onAction={onModerationAction} />
    </Stack>
  );
}
