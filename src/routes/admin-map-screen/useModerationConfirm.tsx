import { type ReactNode, useState } from "react";
import { AdminConfirm } from "../../components/admin/shared/AdminConfirm";

export type ModerationAction = "end" | "resetBoard" | "cleanupCode";

function confirmCopy(action: ModerationAction, target: string) {
  switch (action) {
    case "end":
      return {
        title: "Start the end game?",
        consequence: `Start the end game for ${target} now?`,
        confirmLabel: "Start end game",
        busyLabel: "Starting…",
      };
    case "resetBoard":
      return {
        title: "Reset the board?",
        consequence: `Clear the board for ${target}? Active annotations are removed, open questions are cancelled and the timer goes back to zero.`,
        confirmLabel: `Reset board for ${target}`,
        busyLabel: "Resetting…",
      };
    case "cleanupCode":
      return {
        title: "End and retire the join code?",
        consequence: `End ${target} and retire its join code? The session is marked ended.`,
        confirmLabel: `End and retire ${target}`,
        busyLabel: "Ending…",
      };
  }
}

export function useModerationConfirm({
  sessionCode,
  run,
  onSucceeded,
}: {
  sessionCode: string | null;
  run: (action: ModerationAction) => Promise<void>;
  onSucceeded?: (action: ModerationAction) => void;
}): { request: (action: ModerationAction) => void; confirm: ReactNode } {
  const [pending, setPending] = useState<ModerationAction | null>(null);
  const copy = pending ? confirmCopy(pending, sessionCode ?? "this session") : null;
  const hasCode = Boolean(sessionCode?.trim());
  const cleanupPhrase = sessionCode?.trim() || "CLEANUP";

  const confirm = (
    <AdminConfirm
      opened={pending !== null}
      title={copy?.title ?? ""}
      consequence={copy?.consequence ?? ""}
      confirmLabel={copy?.confirmLabel ?? ""}
      busyLabel={copy?.busyLabel}
      destructive
      confirmPhrase={pending === "cleanupCode" ? cleanupPhrase : undefined}
      confirmInputLabel={
        pending === "cleanupCode" ? (hasCode ? "Type session code" : "Type CLEANUP") : undefined
      }
      onConfirm={async () => {
        if (!pending) return;
        await run(pending);
        onSucceeded?.(pending);
      }}
      onClose={() => setPending(null)}
    />
  );

  return { request: setPending, confirm };
}
