import { Stack } from "@mantine/core";
import { AdminRegion } from "@/components/admin/shared/AdminRegion";
import { AdminRegionPad } from "@/components/admin/shared/AdminRegionPad";
import { SessionLogBody } from "@/components/session/log/SessionLogBody";
import type { AnnotationRecord } from "@/domain/map/annotations";
import type { SessionActivityEvent } from "@/domain/session/activity/sessionActivityLog";

interface LogPanelProps {
  events: readonly SessionActivityEvent[];
  annotations: AnnotationRecord[];
  onSelect?: (annotationId: string) => void;
}

export function LogPanel({ events, annotations, onSelect }: LogPanelProps) {
  return (
    <Stack gap={12} data-testid="admin-log-panel">
      <AdminRegion title="Session log" scroll={false}>
        <AdminRegionPad>
          <SessionLogBody
            events={events}
            annotations={annotations}
            onDelete={() => undefined}
            onEdit={() => undefined}
            readOnly
            compact
            onSelect={onSelect}
          />
        </AdminRegionPad>
      </AdminRegion>
    </Stack>
  );
}
