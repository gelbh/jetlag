import { getFirestore } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  cursorApiKey,
  cursorCloudAgentModelId,
  cursorHotfixRepoUrl,
  cursorHotfixStartingRef,
  posthogProjectApiKey,
} from "../handlers/incident/shared.mjs";
import { pollSessionOpsAndFixCaseCode } from "../incident/fixCaseCodePoller.mjs";
import { withFunctionsExceptionHandler } from "../lib/functionsException.mjs";

export const pollSessionOpsAgentRuns = onSchedule(
  {
    schedule: "every 1 minutes",
    secrets: [posthogProjectApiKey, cursorApiKey],
    timeoutSeconds: 60,
  },
  withFunctionsExceptionHandler(async () => {
    const db = getFirestore();
    const deps = {
      apiKey: cursorApiKey.value(),
      repositoryUrl: cursorHotfixRepoUrl.value(),
      startingRef: cursorHotfixStartingRef.value(),
      modelId: cursorCloudAgentModelId.value(),
    };
    await pollSessionOpsAndFixCaseCode(db, deps);
  }),
);
