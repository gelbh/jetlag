import type { PlayerLocationRole } from "@/domain/session/activity/sessionChat";
import type { MemberRoles } from "@/domain/session/players/playerRole";

export function playerLocationPublishEligible(args: {
  memberUids: readonly string[] | undefined;
  memberRoles: MemberRoles | undefined | null;
  uid: string;
  role: PlayerLocationRole;
}): boolean {
  if (!args.memberUids?.includes(args.uid)) {
    return false;
  }

  const roles = args.memberRoles;
  const legacy = roles == null || Object.keys(roles).length === 0;

  if (args.role === "hider") {
    return !legacy && roles[args.uid] === "hider";
  }

  return legacy || roles[args.uid] === "seeker";
}
