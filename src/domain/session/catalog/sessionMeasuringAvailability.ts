import { CUSTOM_QUESTION_PACK_MEASURING } from "../../questions/customQuestionPack";
import {
  BASE_MEASURING_CATALOG,
  CUSTOM_PACK_GATED_MEASURING,
  type MeasuringCatalogOption,
} from "../../questions/measuring/measuringCatalog";
import { applyRegionPackMeasuringLabels } from "../../regions/regionPackLabels";
import type { SessionRulesInput } from "../rules";
import { customCategoryToMeasuringOption } from "./customCategoryMeasuringOption";
import { customMeasureGeometryToMeasuringOption } from "./customMeasureGeometryCatalog";

function withRegionPackMeasuringLabels(
  options: MeasuringCatalogOption[],
  session: SessionRulesInput,
): MeasuringCatalogOption[] {
  return options.map((option) => applyRegionPackMeasuringLabels(option, session.regionPackId));
}

export function isCustomQuestionPackEnabled(session: SessionRulesInput): boolean {
  return session.customQuestionPackEnabled === true;
}

export function baseMeasuringCatalog(): readonly MeasuringCatalogOption[] {
  return BASE_MEASURING_CATALOG;
}

export function availableMeasuringCatalog(session: SessionRulesInput): MeasuringCatalogOption[] {
  const base = [...baseMeasuringCatalog()];
  const pack = isCustomQuestionPackEnabled(session)
    ? [...CUSTOM_PACK_GATED_MEASURING, ...CUSTOM_QUESTION_PACK_MEASURING]
    : [];
  const hostCustom = (session.customCategories ?? []).map(customCategoryToMeasuringOption);
  const customGeo = (session.customMeasureGeometries ?? []).map(
    customMeasureGeometryToMeasuringOption,
  );

  return withRegionPackMeasuringLabels([...base, ...pack, ...hostCustom, ...customGeo], session);
}

export function resolveAvailableMeasuringOption(
  kind: string,
  session: SessionRulesInput,
): MeasuringCatalogOption | null {
  return availableMeasuringCatalog(session).find((option) => option.id === kind) ?? null;
}
