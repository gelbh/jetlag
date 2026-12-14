import { Button, Group, Stack, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import type { IncidentCodingAgentState } from "../../../domain/incident/incidentTypes";
import {
  type LaunchIncidentCursorAgentResult,
  launchIncidentCursorAgent,
} from "../../../services/incident/incidentApi";
import { DESK_RAISED_BUTTON } from "../shared/adminSurface";

const launchButton = {
  h: 40,
  radius: 12,
  variant: "default",
} as const;

function failedCursorBanner(agent: IncidentCodingAgentState | null | undefined) {
  if (agent?.status !== "failed") {
    return null;
  }
  const message = agent.lastError?.message?.trim() ?? "";
  if (!message) {
    return null;
  }
  const code = agent.lastError?.code?.trim() ?? "";
  return (
    <Text role="alert" size="xs" c="var(--color-status-error)">
      {code ? `${code}: ${message}` : message}
    </Text>
  );
}

function codingAgentHint(agent: IncidentCodingAgentState | null | undefined): string {
  if (!agent) {
    return "Force-launch a Cursor coding agent into the private hotfix thread.";
  }
  switch (agent.status) {
    case "launched":
      return agent.forced ? "Cursor agent launched (admin force)." : "Cursor agent launched.";
    case "failed":
      return "Last launch failed - see the hotfix thread for upstream detail, then retry.";
    case "misconfigured":
      return "Cursor API is not configured - fix the secret, then retry.";
    default: {
      const _exhaustive: never = agent.status;
      return _exhaustive;
    }
  }
}

export interface AdminIncidentCursorLaunchProps {
  incidentId: string | null;
  agent?: IncidentCodingAgentState | null;
  disabled?: boolean;
  launchCursorAgentFn?: (incidentId: string) => Promise<LaunchIncidentCursorAgentResult>;
  openExternalUrlFn?: (url: string) => void;
  onMessage?: (message: { tone: "ok" | "error"; text: string } | null) => void;
}

function openInNewTab(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function AdminIncidentCursorLaunch({
  incidentId,
  agent = null,
  disabled = false,
  launchCursorAgentFn = launchIncidentCursorAgent,
  openExternalUrlFn = openInNewTab,
  onMessage,
}: AdminIncidentCursorLaunchProps) {
  const [busy, setBusy] = useState(false);
  const [localAgent, setLocalAgent] = useState<IncidentCodingAgentState | null>(null);

  const effectiveAgent = agent?.cursorAgentId ? agent : (localAgent ?? agent);
  const actionsDisabled = disabled || !incidentId;
  const agentUrl =
    typeof effectiveAgent?.cursorAgentUrl === "string" && effectiveAgent.cursorAgentUrl.trim()
      ? effectiveAgent.cursorAgentUrl.trim()
      : null;
  const failed = effectiveAgent?.status === "failed" || effectiveAgent?.status === "misconfigured";
  const hasOpenableAgent = Boolean(effectiveAgent?.cursorAgentId && agentUrl && !failed);
  const waitingForLink = Boolean(effectiveAgent?.cursorAgentId && !agentUrl && !failed);

  const onLaunch = async () => {
    if (!incidentId) {
      return;
    }
    setBusy(true);
    onMessage?.(null);
    try {
      const result = await launchCursorAgentFn(incidentId);
      setLocalAgent({
        status: "launched",
        cursorAgentId: result.agentId ?? null,
        cursorAgentUrl: result.agentUrl ?? null,
        cursorRunId: result.runId ?? null,
        forced: true,
      });
      onMessage?.({
        tone: "ok",
        text: result.agentUrl
          ? "Cursor agent launched."
          : "Cursor agent launched (no URL returned).",
      });
    } catch (err) {
      onMessage?.({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not launch the Cursor agent.",
      });
    }
    setBusy(false);
  };

  const hint = codingAgentHint(effectiveAgent);
  const banner = failedCursorBanner(effectiveAgent);

  const raised = { ...launchButton, style: actionsDisabled ? undefined : DESK_RAISED_BUTTON };

  const withBanner = (control: ReactNode) =>
    banner ? (
      <Stack gap={4}>
        {banner}
        {control}
      </Stack>
    ) : (
      control
    );

  if (hasOpenableAgent) {
    return withBanner(
      <Button
        type="button"
        {...raised}
        title={hint}
        disabled={actionsDisabled}
        onClick={() => {
          if (agentUrl) {
            openExternalUrlFn(agentUrl);
          }
        }}
      >
        Open agent
      </Button>,
    );
  }

  if (waitingForLink) {
    return withBanner(
      <Group gap={4} wrap="nowrap">
        <Button type="button" {...launchButton} style={undefined} title={hint} disabled>
          Agent launched, waiting for link
        </Button>
        <Button
          type="button"
          variant="subtle"
          size="compact-sm"
          disabled={actionsDisabled || busy}
          onClick={() => void onLaunch()}
        >
          {busy ? "Launching…" : "Retry"}
        </Button>
      </Group>,
    );
  }

  return withBanner(
    <Button
      type="button"
      {...raised}
      style={actionsDisabled || busy ? undefined : DESK_RAISED_BUTTON}
      title={hint}
      disabled={actionsDisabled || busy}
      onClick={() => void onLaunch()}
    >
      {busy ? "Launching…" : failed ? "Retry launch" : "Launch agent"}
    </Button>,
  );
}
