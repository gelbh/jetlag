import type { AnnotationRecord } from "../map/annotations";
import type { PendingQuestionRecord } from "../session/activity/sessionChat";
import { resolveAvailableMeasuringOption } from "../session/catalog/sessionMeasuringAvailability";
import type { SessionRulesInput } from "../session/rules";
import { buildCatalogHelpers } from "./catalogHelpers";
import { resolveCustomPackMeasuringOption } from "./customQuestionPack";
import {
  BASE_MEASURING_CATALOG,
  BODY_OF_WATER_MEASURING_QUESTION,
  COASTLINE_MEASURING_QUESTION,
  DEFAULT_MEASURING_FROM_KIND,
  MEASURE_RULE_SUMMARY,
  MEASURING_CATALOG,
  type MeasuringCatalogOption,
  type MeasuringFromKind,
  type MeasuringGroupId,
  type MeasuringLocationCategory,
  type MeasuringQuestionDefinition,
  type MeasuringSubject,
  type MeasuringTargetKind,
  SEA_LEVEL_MEASURING_QUESTION,
} from "./measuring/measuringCatalog";

const DEFAULT_MEASURING_SESSION: SessionRulesInput = { gameSize: "medium" };

export type {
  MeasuringAnswer,
  MeasuringCatalogOption,
  MeasuringFromKind,
  MeasuringGroupId,
  MeasuringLocationCategory,
  MeasuringQuestionDefinition,
  MeasuringSubject,
  MeasuringTargetKind,
  MeasuringTargetMode,
} from "./measuring/measuringCatalog";

export {
  BASE_MEASURING_CATALOG,
  BODY_OF_WATER_DEFINITION,
  BODY_OF_WATER_MEASURING_QUESTION,
  COASTLINE_DEFINITION,
  COASTLINE_MEASURING_QUESTION,
  CUSTOM_PACK_GATED_MEASURING,
  CUSTOM_PACK_GATED_MEASURING_IDS,
  DEFAULT_MEASURING_FROM_KIND,
  isCustomPackGatedMeasuringId,
  MEASURE_RULE_SUMMARY,
  MEASURING_CATALOG,
  MEASURING_GROUPS,
  SEA_LEVEL_DEFINITION,
  SEA_LEVEL_MEASURING_QUESTION,
} from "./measuring/measuringCatalog";

export function measuringCatalogOption(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): MeasuringCatalogOption | undefined {
  const available = resolveAvailableMeasuringOption(kind, session);
  if (available) {
    return available;
  }

  // Definitional fallback for labels / prompts on ids that are not currently pickable
  // (pack-gated, historical). Pick paths must use applyMeasuringFromKind instead.
  return (
    MEASURING_CATALOG.find((option) => option.id === kind) ??
    resolveCustomPackMeasuringOption(kind) ??
    undefined
  );
}

export function measuringCatalogOptionsForGroup(
  groupId: MeasuringGroupId,
): readonly MeasuringCatalogOption[] {
  return MEASURING_CATALOG.filter((option) => option.groupId === groupId);
}

export function measuringFromKind(
  subject: MeasuringSubject,
  locationCategory?: MeasuringLocationCategory | "place",
): MeasuringFromKind {
  if (subject === "coastline") {
    return "coastline";
  }

  if (subject === "sea_level") {
    return "sea_level";
  }

  if (locationCategory === "place") {
    return "custom_place";
  }

  return locationCategory ?? DEFAULT_MEASURING_FROM_KIND;
}

export function applyMeasuringFromKind(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): {
  subject: MeasuringSubject;
  locationCategory: MeasuringLocationCategory;
} | null {
  const option = resolveAvailableMeasuringOption(kind, session);
  if (!option) {
    return null;
  }

  if (option.subject === "coastline" || option.subject === "sea_level") {
    return {
      subject: option.subject,
      locationCategory: DEFAULT_MEASURING_FROM_KIND,
    };
  }

  return {
    subject: "location",
    locationCategory: kind as MeasuringLocationCategory,
  };
}

export function measuringLocationOverpassSelectors(
  category: MeasuringLocationCategory,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): readonly string[] {
  return measuringCatalogOption(category, session)?.overpassSelectors ?? [];
}

export function measuringLinearOverpassSelectors(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): readonly string[] {
  return measuringCatalogOption(kind, session)?.linearSelectors ?? [];
}

export function measuringLocationLabel(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): string {
  return measuringCatalogOption(kind, session)?.label ?? "Place";
}

export function measuringQuestionFor(
  subject: MeasuringSubject,
  locationCategory?: MeasuringLocationCategory,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): MeasuringQuestionDefinition {
  const kind = measuringFromKind(subject, locationCategory);
  const option = measuringCatalogOption(kind, session);

  if (subject === "sea_level") {
    return SEA_LEVEL_MEASURING_QUESTION;
  }

  if (subject === "coastline") {
    return COASTLINE_MEASURING_QUESTION;
  }

  if (locationCategory === "body_of_water") {
    return BODY_OF_WATER_MEASURING_QUESTION;
  }

  return {
    subject: "location",
    prompt: `Compared to me, are you closer to or further from ${option?.promptNoun ?? "this place"}?`,
    ruleSummary: MEASURE_RULE_SUMMARY,
  };
}

export function measuringQuestionLabel(
  subject: MeasuringSubject,
  locationCategory?: MeasuringLocationCategory,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): string {
  const kind = measuringFromKind(subject, locationCategory);
  const option = measuringCatalogOption(kind, session);
  return `Measure · ${option?.label.toLowerCase() ?? "place"}`;
}

export function measuringTargetLabel(
  subject: MeasuringSubject,
  locationCategory?: MeasuringLocationCategory,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): string {
  const kind = measuringFromKind(subject, locationCategory);
  return measuringLocationLabel(kind, session);
}

export function measuringSupportsSearch(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): boolean {
  return measuringCatalogOption(kind, session)?.supportsSearch ?? false;
}

export function measuringSupportsNearest(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): boolean {
  return measuringCatalogOption(kind, session)?.supportsNearest ?? false;
}

export function measuringSupportsMapTarget(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): boolean {
  return measuringCatalogOption(kind, session)?.supportsMapTarget ?? false;
}

export function measuringUsesAllPlacesInArea(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): boolean {
  const option = resolveAvailableMeasuringOption(kind, session);
  if (!option) {
    return false;
  }

  return (
    option.subject === "location" &&
    option.targetKind === "point" &&
    option.id !== "custom_place" &&
    option.overpassSelectors.length > 0
  );
}

export function measuringMultiPlaceTargetLabel(
  count: number,
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): string {
  const label = measuringLocationLabel(kind, session).toLowerCase();
  if (count === 1) {
    return `1 ${label}`;
  }

  return `${count} ${label}s`;
}

export function measuringBudgetedMultiPlaceTargetLabel(
  n: number,
  m: number,
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): string {
  if (m <= n) {
    return measuringMultiPlaceTargetLabel(n, kind, session);
  }

  const label = measuringLocationLabel(kind, session).toLowerCase();
  return `using ${n} of ${m} ${label}s`;
}

export function measuringTargetKind(
  kind: MeasuringFromKind,
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): MeasuringTargetKind {
  return measuringCatalogOption(kind, session)?.targetKind ?? "point";
}

export function isMeasuringLinearLocation(
  subject: MeasuringSubject,
  locationCategory?: MeasuringLocationCategory | "place",
  session: SessionRulesInput = DEFAULT_MEASURING_SESSION,
): boolean {
  if (subject !== "location") {
    return false;
  }

  const targetKind = measuringTargetKind(measuringFromKind(subject, locationCategory), session);
  return targetKind === "linear" || targetKind === "polygon";
}

function readMeasuringFromKindFromAnnotation(
  annotation: AnnotationRecord,
): MeasuringFromKind | null {
  if (annotation.type !== "measuring" || !annotation.metadata.measuringSubject) {
    return null;
  }

  return measuringFromKind(
    annotation.metadata.measuringSubject,
    annotation.metadata.measuringLocationCategory,
  );
}

export function readMeasuringFromKindFromPending(
  question: PendingQuestionRecord,
): MeasuringFromKind | null {
  if (question.toolType !== "measuring") {
    return null;
  }

  const subject = question.placement.metadata.measuringSubject;
  if (subject !== "coastline" && subject !== "location" && subject !== "sea_level") {
    return null;
  }

  const locationCategory = question.placement.metadata.measuringLocationCategory;
  return measuringFromKind(
    subject,
    typeof locationCategory === "string"
      ? (locationCategory as MeasuringLocationCategory | "place")
      : undefined,
  );
}

const measuringCatalogHelpers = buildCatalogHelpers<MeasuringFromKind>({
  toolType: "measuring",
  readOptionFromAnnotation: readMeasuringFromKindFromAnnotation,
  readOptionFromPending: readMeasuringFromKindFromPending,
});

export function usedMeasuringFromKinds(
  annotations: readonly AnnotationRecord[],
  exceptAnnotationId?: string,
): Set<MeasuringFromKind> {
  return measuringCatalogHelpers.usedOptionsFromAnnotations(annotations, exceptAnnotationId);
}

export function usedMeasuringFromKindsForSession(
  annotations: readonly AnnotationRecord[],
  pendingQuestions: readonly PendingQuestionRecord[],
  exceptAnnotationId?: string,
): Set<MeasuringFromKind> {
  const used = usedMeasuringFromKinds(annotations, exceptAnnotationId);
  for (const id of measuringCatalogHelpers.usedOptionsFromPending(pendingQuestions)) {
    used.add(id);
  }
  return used;
}

export function firstAvailableMeasuringFromKind(
  usedKinds: ReadonlySet<MeasuringFromKind>,
  catalog: readonly MeasuringCatalogOption[] = BASE_MEASURING_CATALOG,
): MeasuringFromKind | null {
  return measuringCatalogHelpers.firstAvailableFromCatalog(catalog, usedKinds);
}

export function measuringFromKindUseCount(
  annotations: readonly AnnotationRecord[],
  kind: MeasuringFromKind,
  exceptAnnotationId?: string,
): number {
  return measuringCatalogHelpers.optionUseCountFromAnnotations(
    annotations,
    kind,
    exceptAnnotationId,
  );
}

export function measuringFromKindUseCountFromPending(
  pendingQuestions: readonly PendingQuestionRecord[],
  kind: MeasuringFromKind,
  exceptQuestionId?: string,
): number {
  return measuringCatalogHelpers.optionUseCountFromPending(
    pendingQuestions,
    kind,
    exceptQuestionId,
  );
}
