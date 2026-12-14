import { Stack } from "@mantine/core";
import { AdminRegion } from "@/components/admin/shared/AdminRegion";
import { AdminRegionPad } from "@/components/admin/shared/AdminRegionPad";
import { ChatPanelBody } from "@/components/chat/ChatPanelBody";
import { EmptyState } from "@/components/ui/feedback/EmptyState";
import type {
  PendingQuestionRecord,
  SessionMessageRecord,
} from "@/domain/session/activity/sessionChat";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import type { SessionRulesInput } from "@/domain/session/rules";

interface ChatPanelProps {
  messages: readonly SessionMessageRecord[];
  pendingQuestions: readonly PendingQuestionRecord[];
  sessionRules: SessionRulesInput;
  sessionId: string | null | undefined;
  senderUid: string | null | undefined;
  senderRole: PlayerRole;
  isHider: boolean;
}

export function ChatPanel({
  messages,
  pendingQuestions,
  sessionRules,
  sessionId,
  senderUid,
  senderRole,
  isHider,
}: ChatPanelProps) {
  const readySessionId = sessionId || null;
  const readySenderUid = senderUid || null;

  return (
    <Stack gap={12} data-testid="admin-chat-panel" style={{ flex: 1, minHeight: 0 }}>
      <AdminRegion title="Chat" scroll={false}>
        <AdminRegionPad>
          {readySessionId && readySenderUid ? (
            <Stack gap={0} style={{ flex: 1, minHeight: 0, height: "100%" }}>
              <ChatPanelBody
                messages={messages}
                pendingQuestions={pendingQuestions}
                sessionRules={sessionRules}
                sessionId={readySessionId}
                senderUid={readySenderUid}
                senderRole={senderRole}
                isHider={isHider}
                onAnswerQuestion={async () => undefined}
                readOnly
              />
            </Stack>
          ) : (
            <EmptyState>No session chat.</EmptyState>
          )}
        </AdminRegionPad>
      </AdminRegion>
    </Stack>
  );
}
