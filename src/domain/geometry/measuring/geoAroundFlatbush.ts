import type Flatbush from "flatbush";

const RAD = Math.PI / 180;

class MinHeap {
  ids = new Uint32Array(64);
  dists = new Float64Array(64);
  size = 0;

  push(id: number, dist: number): void {
    let pos = this.size++;
    if (pos === this.ids.length) {
      const ids = new Uint32Array(pos * 2);
      const dists = new Float64Array(pos * 2);
      ids.set(this.ids);
      dists.set(this.dists);
      this.ids = ids;
      this.dists = dists;
    }
    const { ids, dists } = this;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      const parentDist = dists[parent]!;
      if (dist >= parentDist) break;
      ids[pos] = ids[parent]!;
      dists[pos] = parentDist;
      pos = parent;
    }
    ids[pos] = id;
    dists[pos] = dist;
  }

  pop(): number {
    const { ids, dists } = this;
    const top = ids[0]!;
    const last = --this.size;
    const id = ids[last]!;
    const dist = dists[last]!;
    let pos = 0;
    for (;;) {
      let child = pos * 2 + 1;
      if (child >= last) break;
      if (child + 1 < last && dists[child + 1]! < dists[child]!) child++;
      if (dists[child]! >= dist) break;
      ids[pos] = ids[child]!;
      dists[pos] = dists[child]!;
      pos = child;
    }
    ids[pos] = id;
    dists[pos] = dist;
    return top;
  }
}

const heap = new MinHeap();

/**
 * Geodesic k-nearest boxes on a finished Flatbush index (lng/lat bboxes).
 * Port of geoflatbush `around`.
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

  heap.size = 0;
  heap.push((boxes.length - 4) << 1, 0);

  while (heap.size) {
    const top = heap.pop();
    if (top & 1) {
      result.push(top >>> 1);
      if (result.length >= maxResults) {
        break;
      }
      continue;
    }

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
        heap.push((childIndex << 1) | 1, negCosDist);
      } else {
        heap.push(childIndex << 1, negCosDist);
      }
    }
  }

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
