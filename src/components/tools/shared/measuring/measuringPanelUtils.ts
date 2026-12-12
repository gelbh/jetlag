import {
  type MeasuringFromKind,
  type MeasuringLocationCategory,
  type MeasuringSubject,
  measuringTargetKind,
  measuringTargetLabel,
  measuringUsesAllPlacesInArea,
} from "@/domain/questions";
import type { SessionRulesInput } from "@/domain/session/rules";

export type MeasuringSearchRole = "seeker" | "target";

export function measuringUsesDebouncedSeekerResolve(
  subject: MeasuringSubject,
  measureFrom: MeasuringFromKind,
  session?: SessionRulesInput,
): boolean {
  const targetKind = measuringTargetKind(measureFrom, session);
  return (
    subject === "coastline" ||
    subject === "sea_level" ||
    measuringUsesAllPlacesInArea(measureFrom, session) ||
    targetKind === "linear" ||
    targetKind === "polygon"
  );
}

export function anchorResolveLoadingMessage(
  subject: MeasuringSubject,
  measureFrom: MeasuringFromKind,
  locationCategory?: MeasuringLocationCategory,
  session?: SessionRulesInput,
): string | null {
  if (!measuringUsesDebouncedSeekerResolve(subject, measureFrom, session)) {
    return null;
  }

  if (subject === "coastline") {
    return "Finding coastline in the play area…";
  }

  if (subject === "sea_level") {
    return "Reading elevation and shading the play area…";
  }

  const targetLabel = measuringTargetLabel(subject, locationCategory, session);
  return `Loading ${targetLabel.toLowerCase()}s in the play area…`;
}
