import type {
  MeasuringCatalogOption,
  MeasuringFromKind,
} from "../../questions/measuring/measuringCatalog";
import type { SessionCustomCategory } from "./sessionCustomContent";

export function customCategoryToMeasuringOption(
  category: SessionCustomCategory,
): MeasuringCatalogOption {
  return {
    id: category.id as MeasuringFromKind,
    groupId: "poi",
    label: category.label,
    promptNoun: category.promptNoun.startsWith("a ")
      ? category.promptNoun
      : `a ${category.promptNoun}`,
    subject: "location",
    targetKind: "point",
    overpassSelectors: category.overpassSelectors,
    linearSelectors: [],
    supportsSearch: false,
    supportsNearest: true,
    supportsMapTarget: true,
  };
}
