import { expose } from "comlink";
import { runEndGameMaskFromDisks, runMaskFromUnionInput } from "../kernel/mask/maskKernelRunner";

expose({
  buildMaskFromUnionInput: runMaskFromUnionInput,
  buildEndGameMaskFromDisks: runEndGameMaskFromDisks,
});
