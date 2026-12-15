import { SimpleGrid, Stack } from "@mantine/core";
import { StatCell } from "@/components/admin/shared/StatCell";
import { APP_VERSION } from "@/domain/device/changelog";
import type { SessionRecord } from "@/domain/map/annotations";
import type { TimerState } from "@/domain/session/timer/timer";
import { AdminDiagRow } from "../../../components/admin/shared/AdminDiagRow";
import { AdminRegion } from "../../../components/admin/shared/AdminRegion";
import { AdminRegionPad } from "../../../components/admin/shared/AdminRegionPad";

function formatTimestamp(value: string | undefined): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

interface OverviewPanelProps {
  session: SessionRecord;
  syncStatusLabel: string;
  annotationCount: number;
  seekerCount: number;
  hiderCount: number;
  questionCount: number;
  messageCount: number;
  timerState: TimerState;
}

export function OverviewPanel({
  session,
  syncStatusLabel,
  annotationCount,
  seekerCount,
  hiderCount,
  questionCount,
  messageCount,
  timerState,
}: OverviewPanelProps) {
  const diagnosticRows: Array<{ label: string; value: string }> = [
    { label: "Session ID", value: session.id },
    { label: "Code", value: session.code ?? "—" },
    { label: "Host app version", value: session.hostAppVersion ?? "—" },
    { label: "Game size", value: session.gameSize ?? "—" },
    { label: "Tier", value: session.tier ?? "free" },
    { label: "Created", value: formatTimestamp(session.createdAt) },
    { label: "Sync", value: syncStatusLabel },
    { label: "Companion", value: APP_VERSION },
  ];

  const stats = [
    { label: "Annotations", value: String(annotationCount) },
    { label: "Seekers", value: String(seekerCount) },
    { label: "Hiders", value: String(hiderCount) },
    { label: "Questions", value: String(questionCount) },
    { label: "Messages", value: String(messageCount) },
    {
      label: "Timer",
      value:
        timerState.runningSince !== null
          ? "Running"
          : timerState.accumulatedMs > 0
            ? "Paused"
            : "Idle",
    },
  ];

  return (
    <Stack gap={12}>
      <AdminRegion title="Live stats" scroll={false}>
        <AdminRegionPad>
          <SimpleGrid cols={2} spacing="sm" verticalSpacing="xs">
            {stats.map((stat) => (
              <StatCell key={stat.label} label={stat.label} value={stat.value} />
            ))}
          </SimpleGrid>
        </AdminRegionPad>
      </AdminRegion>

      <AdminRegion title="Diagnostics" scroll={false}>
        <AdminRegionPad>
          <Stack component="dl" gap="xs" m={0}>
            {diagnosticRows.map((row) => (
              <AdminDiagRow key={row.label} label={row.label}>
                {row.value}
              </AdminDiagRow>
            ))}
          </Stack>
        </AdminRegionPad>
      </AdminRegion>
    </Stack>
  );
}
