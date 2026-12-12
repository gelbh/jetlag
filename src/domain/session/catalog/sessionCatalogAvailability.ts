import {
  CUSTOM_QUESTION_PACK_MATCHING,
  isCustomQuestionPackCategoryId,
} from "../../questions/customQuestionPack";
import type { MatchingCategoryDefinition } from "../../questions/matchingQuestions";
import {
  customCategoryToMatchingDefinition,
  MATCHING_CATEGORIES,
} from "../../questions/matchingQuestions";
import { isCustomPackGatedMeasuringId } from "../../questions/measuring/measuringCatalog";
import { applyRegionPackMatchingLabels } from "../../regions/regionPackLabels";
import type { SessionRulesInput } from "../rules";
import type { SessionCustomMeasureGeometry } from "./customMeasureGeometry";
import { baseMeasuringCatalog, isCustomQuestionPackEnabled } from "./sessionMeasuringAvailability";

export {
  availableMeasuringCatalog,
  baseMeasuringCatalog,
  isCustomQuestionPackEnabled,
  resolveAvailableMeasuringOption,
} from "./sessionMeasuringAvailability";

function withRegionPackMatchingLabels(
  categories: MatchingCategoryDefinition[],
  session: SessionRulesInput,
): MatchingCategoryDefinition[] {
  return categories.map((category) =>
    applyRegionPackMatchingLabels(category, session.regionPackId),
  );
}

export const BASE_MATCHING_CATEGORY_COUNT = 20;
export const BASE_MEASURING_CATALOG_COUNT = 20;

export function isExpansionPackEnabled(session: SessionRulesInput): boolean {
  return session.expansionPackEnabled === true;
}

export function isPreviewQuestionBeforeSendEnabled(session: SessionRulesInput): boolean {
  return session.previewQuestionBeforeSend === true;
}

export function baseMatchingCategories(): readonly MatchingCategoryDefinition[] {
  return MATCHING_CATEGORIES.filter((category) => category.phase === 1);
}

export function availableMatchingCategories(
  session: SessionRulesInput,
): MatchingCategoryDefinition[] {
  const base = [...baseMatchingCategories()];
  const pack = isCustomQuestionPackEnabled(session) ? [...CUSTOM_QUESTION_PACK_MATCHING] : [];
  const hostCustom = (session.customCategories ?? []).map(customCategoryToMatchingDefinition);

  return withRegionPackMatchingLabels([...base, ...pack, ...hostCustom], session);
}

export function resolveAvailableMatchingCategory(
  categoryId: string,
  session: SessionRulesInput,
): MatchingCategoryDefinition | null {
  return (
    availableMatchingCategories(session).find((category) => category.id === categoryId) ?? null
  );
}

export function isCategoryInDefaultPicker(categoryId: string, session: SessionRulesInput): boolean {
  if (isCustomQuestionPackCategoryId(categoryId)) {
    return isCustomQuestionPackEnabled(session);
  }

  if (isCustomPackGatedMeasuringId(categoryId)) {
    return isCustomQuestionPackEnabled(session);
  }

  if (categoryId.startsWith("custom:")) {
    return (session.customCategories ?? []).some((category) => category.id === categoryId);
  }

  if (categoryId.startsWith("custom_geo:")) {
    return (session.customMeasureGeometries ?? []).some((geometry) => geometry.id === categoryId);
  }

  return (
    baseMatchingCategories().some((category) => category.id === categoryId) ||
    baseMeasuringCatalog().some((option) => option.id === categoryId)
  );
}

export function assertBaseCatalogIntegrity(): {
  matchingCount: number;
  measuringCount: number;
} {
  return {
    matchingCount: baseMatchingCategories().length,
    measuringCount: baseMeasuringCatalog().length,
  };
}

export function customMeasureGeometriesForSession(
  session: SessionRulesInput,
): readonly SessionCustomMeasureGeometry[] {
  return session.customMeasureGeometries ?? [];
}
