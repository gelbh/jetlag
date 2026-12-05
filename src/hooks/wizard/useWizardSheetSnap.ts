import { useSyncExternalStore } from "react";
import { isQuestionDockTool } from "../../domain/map/tools";
import type { MapTool } from "../../domain/map/tools/mapToolTypes";
import {
  isWizardPlacePhaseStep,
  sheetSnapFromStepId,
  type WizardSheetSnap,
} from "../../domain/wizard/phaseToSheetSnap";
import { getLatestWizardStepIdForTool, subscribeWizardStep } from "../tools/useSyncWizardStepRef";

export function useWizardSheetSnap(activeTool: MapTool) {
  const wizardActive = activeTool !== "none" && isQuestionDockTool(activeTool);
  const toolId = wizardActive ? activeTool : null;

  const wizardStepId = useSyncExternalStore(
    subscribeWizardStep,
    () => (toolId ? getLatestWizardStepIdForTool(toolId) : null),
    () => null,
  );

  const sheetSnap: WizardSheetSnap = wizardStepId ? sheetSnapFromStepId(wizardStepId) : "mid";
  const mapAttentionActive =
    wizardActive && wizardStepId !== null && isWizardPlacePhaseStep(wizardStepId);

  return {
    wizardStepId,
    sheetSnap,
    mapAttentionActive,
  };
}
