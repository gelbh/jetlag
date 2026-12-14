import { Stack } from "@mantine/core";
import { AdminRegion } from "@/components/admin/shared/AdminRegion";
import { AdminRegionPad } from "@/components/admin/shared/AdminRegionPad";
import { ChatPanelBody } from "@/components/chat/ChatPanelBody";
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
  sessionId: string | null;
  senderUid: string | null;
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
  const ready = Boolean(sessionId && senderUid);

  return (
    <Stack
      gap={12}
      data-testid="admin-chat-panel"
      style={{ flex: 1, minHeight: 0, height: "100%" }}
    >
      <AdminRegion title="Chat" scroll={false} empty={ready ? undefined : "No session chat."}>
        {ready && sessionId && senderUid ? (
          <AdminRegionPad>
            <Stack gap={0} style={{ flex: 1, minHeight: 0, height: "100%" }}>
              <ChatPanelBody
                messages={messages}
                pendingQuestions={pendingQuestions}
                sessionRules={sessionRules}
                sessionId={sessionId}
                senderUid={senderUid}
                senderRole={senderRole}
                isHider={isHider}
                onAnswerQuestion={async () => undefined}
                readOnly
              />
            </Stack>
          </AdminRegionPad>
        ) : null}
      </AdminRegion>
    </Stack>
  );
}
