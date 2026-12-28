import { loadKernelWasm, parseWasmFeature } from "../kernelWasmPkg";
import type { DiskSpec, PolygonFeature } from "../types";

export async function wasmUnionDisksArc(disks: DiskSpec[]): Promise<PolygonFeature | null> {
  const wasm = await loadKernelWasm();
  const result = wasm.union_disks_arc_json(JSON.stringify(disks));
  return parseWasmFeature(result);
}
