import { expose } from "comlink";
import {
  dispatchEndGameMaskFromDisks,
  dispatchMaskFromUnionInput,
} from "../kernel/mask/maskKernelRunner";

expose({
  buildMaskFromUnionInput: dispatchMaskFromUnionInput,
  buildEndGameMaskFromDisks: dispatchEndGameMaskFromDisks,
});
