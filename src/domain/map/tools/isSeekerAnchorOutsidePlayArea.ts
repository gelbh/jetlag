import { isPointInGameArea, type LatLngTuple } from "../../geometry/gameArea/geometry";
import type { GameArea } from "../annotations";

export function isSeekerAnchorOutsidePlayArea(
  point: LatLngTuple | null,
  gameArea: GameArea,
): boolean {
  return point !== null && !isPointInGameArea(point, gameArea);
}
