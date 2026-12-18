import type { SessionNoticeTone } from "@/domain/session/opsNotice";

export interface OpsNoticeTemplate {
  id: string;
  label: string;
  text: string;
  tone: SessionNoticeTone;
  ttlSeconds: number;
}

export const OPS_NOTICE_TEMPLATE_LABEL_MAX = 32;
export const OPS_NOTICE_TEMPLATE_ACTIVE_MAX = 20;

export interface OpsNoticeTemplateRecord extends OpsNoticeTemplate {
  active: boolean;
  sortOrder: number;
  updatedAt: string;
  updatedByUid: string;
}

export function normalizeTemplateLabel(label: unknown): string | null {
  if (typeof label !== "string") return null;
  const trimmed = label.trim();
  if (trimmed.length === 0 || trimmed.length > OPS_NOTICE_TEMPLATE_LABEL_MAX) {
    return null;
  }
  return trimmed;
}

export const OPS_NOTICE_TEMPLATES: readonly OpsNoticeTemplate[] = [
  {
    id: "pause",
    label: "Pause",
    text: "Pause play. Support is checking the board.",
    tone: "warn",
    ttlSeconds: 60,
  },
  {
    id: "resume",
    label: "Resume",
    text: "You can resume. The board is back in play.",
    tone: "info",
    ttlSeconds: 30,
  },
  {
    id: "fair-play",
    label: "Fair play",
    text: "Stay in bounds and keep answers honest.",
    tone: "warn",
    ttlSeconds: 45,
  },
  {
    id: "hold",
    label: "Hold position",
    text: "Hold your position. Do not move until support says so.",
    tone: "warn",
    ttlSeconds: 90,
  },
  {
    id: "wrap-up",
    label: "Wrap up",
    text: "This round is wrapping up. Head to the meetup point.",
    tone: "info",
    ttlSeconds: 60,
  },
];
