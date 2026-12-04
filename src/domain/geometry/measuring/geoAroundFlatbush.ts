import type Flatbush from "flatbush";

const RAD = Math.PI / 180;

/**
 * Geodesic k-nearest boxes on a finished Flatbush index (lng/lat bboxes).
 * Port of geoflatbush `around` for Flatbush 4.9, which removed `_queue` in favor of `_push`/`_pop`.
 */
export function geoAroundFlatbush(
  index: Flatbush,
  lng: number,
  lat: number,
  maxResults = Number.POSITIVE_INFINITY,
): number[] {
  const result: number[] = [];
  const cosLat = Math.cos(lat * RAD);
  const sinLat = Math.sin(lat * RAD);

  const boxes = index._boxes;
  const indices = index._indices;
  const levelBounds = index._levelBounds;
  const nodeSize4 = index.nodeSize * 4;
  const numItems4 = index.numItems * 4;

  index._heapSize = 0;
  index._push((boxes.length - 4) << 1, 0);

  while (index._heapSize) {
    const top = index._heapIds[0]!;
    if (top & 1) {
      index._pop();
      result.push(top >>> 1);
      if (result.length >= maxResults) {
        break;
      }
      continue;
    }

    index._pop();
    const nodeIndex = top >>> 1;
    const isLeafLevel = nodeIndex < numItems4;
    const end = Math.min(nodeIndex + nodeSize4, upperBound(nodeIndex, levelBounds));

    for (let pos = nodeIndex; pos < end; pos += 4) {
      const childIndex = indices[pos >> 2]! | 0;
      const negCosDist = boxNegCosDist(
        lng,
        lat,
        boxes[pos]!,
        boxes[pos + 1]!,
        boxes[pos + 2]!,
        boxes[pos + 3]!,
        cosLat,
        sinLat,
      );

      if (isLeafLevel) {
        index._push((childIndex << 1) | 1, negCosDist);
      } else {
        index._push(childIndex << 1, negCosDist);
      }
    }
  }

  index._heapSize = 0;
  return result;
}

function upperBound(value: number, arr: ArrayLike<number>): number {
  let i = 0;
  let j = arr.length - 1;
  while (i < j) {
    const m = (i + j) >> 1;
    if (arr[m]! > value) {
      j = m;
    } else {
      i = m + 1;
    }
  }
  return arr[i]!;
}

function boxNegCosDist(
  lng: number,
  lat: number,
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
  cosLat: number,
  sinLat: number,
): number {
  if (lng >= minLng && lng <= maxLng) {
    if (lat < minLat) {
      return -Math.cos((minLat - lat) * RAD);
    }
    if (lat > maxLat) {
      return -Math.cos((lat - maxLat) * RAD);
    }
    return -1;
  }

  let westGap = minLng - lng;
  if (westGap < 0) {
    westGap += 360;
  }
  let eastGap = lng - maxLng;
  if (eastGap < 0) {
    eastGap += 360;
  }
  const closestLng = westGap <= eastGap ? minLng : maxLng;
  const cosLngDelta = Math.cos((closestLng - lng) * RAD);

  const dMin = cosAngular(minLat, cosLat, sinLat, cosLngDelta);
  if (minLat === maxLat) {
    return -dMin;
  }
  let d = Math.max(dMin, cosAngular(maxLat, cosLat, sinLat, cosLngDelta));

  const extremumLat = Math.atan(sinLat / (cosLat * cosLngDelta)) / RAD;
  if (extremumLat > minLat && extremumLat < maxLat) {
    d = Math.max(d, cosAngular(extremumLat, cosLat, sinLat, cosLngDelta));
  }

  return -d;
}

function cosAngular(lat: number, cosLat: number, sinLat: number, cosLngDelta: number): number {
  const d = sinLat * Math.sin(lat * RAD) + cosLat * Math.cos(lat * RAD) * cosLngDelta;
  return d < 1 ? d : 1;
}
