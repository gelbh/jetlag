//! Arc-native union of geodesic disks.
//!
//! Boundary arcs on the sphere are stitched into shells and holes, then sampled
//! with an adaptive chord tolerance. Clean-room of that algorithm class (see
//! `circle-union`, Volodymyr Agafonkin, ISC). This module does not translate
//! that package and does not densify disks into a polygon boolean.

use std::collections::HashSet;
use std::f64::consts::{PI, TAU};

use geo::{Coord, LineString, MultiPolygon, Polygon};

use crate::geodesic::EARTH_RADIUS_M;
use crate::mask::{multipolygon_to_feature, DiskSpec};
use crate::types::PolygonFeature;

const CHORD_TOLERANCE_M: f64 = 5.0;
const MIN_POINTS_PER_TURN: usize = 24;
const CONTAINMENT_EPS_M: f64 = 0.05;

#[derive(Clone, Copy)]
struct Vec3 {
    x: f64,
    y: f64,
    z: f64,
}

impl Vec3 {
    fn dot(self, other: Self) -> f64 {
        self.x * other.x + self.y * other.y + self.z * other.z
    }

    fn cross(self, other: Self) -> Self {
        Self {
            x: self.y * other.z - self.z * other.y,
            y: self.z * other.x - self.x * other.z,
            z: self.x * other.y - self.y * other.x,
        }
    }

    fn norm_sq(self) -> f64 {
        self.dot(self)
    }

    fn scaled(self, scale: f64) -> Self {
        Self {
            x: self.x * scale,
            y: self.y * scale,
            z: self.z * scale,
        }
    }

    fn add(self, other: Self) -> Self {
        Self {
            x: self.x + other.x,
            y: self.y + other.y,
            z: self.z + other.z,
        }
    }

    fn normalized(self) -> Self {
        let norm = self.norm_sq().sqrt();
        if norm == 0.0 {
            self
        } else {
            self.scaled(1.0 / norm)
        }
    }
}

struct Circle {
    radius_m: f64,
    center: Vec3,
    east: Vec3,
    north: Vec3,
    cos_rho: f64,
    sin_rho: f64,
}

struct PairHit {
    i: usize,
    j: usize,
    plus_id: usize,
    minus_id: usize,
}

struct CoverEvent {
    theta: f64,
    delta: i8,
    point_id: usize,
}

struct BoundaryArc {
    circle: usize,
    theta_start: f64,
    theta_end: f64,
    start_id: Option<usize>,
    end_id: Option<usize>,
}

struct SampledRing {
    component: usize,
    area: f64,
    coords: Vec<[f64; 2]>,
}

/// Unclipped union of geodesic disks. `DiskSpec.center` is `[lat, lng]`.
pub fn union_disks_arc(disks: &[DiskSpec]) -> Option<PolygonFeature> {
    let circles = prepare_circles(disks);
    if circles.is_empty() {
        return None;
    }
    let (covered, points, pairs, component) = scan_pairs(&circles);
    let arcs = boundary_arcs(&circles, &covered, &points, &pairs);
    let rings = stitch_and_sample(&circles, &points, &component, &arcs).ok()?;
    let multipolygon = rings_to_multipolygon(rings)?;
    multipolygon_to_feature(&multipolygon)
}

fn prepare_circles(disks: &[DiskSpec]) -> Vec<Circle> {
    let mut indexed = Vec::new();
    for (index, disk) in disks.iter().enumerate() {
        let lat = disk.center[0];
        let lng = disk.center[1];
        let radius_m = disk.radius_meters;
        if !lat.is_finite() || !lng.is_finite() || !radius_m.is_finite() || radius_m <= 0.0 {
            continue;
        }
        let rho = radius_m / EARTH_RADIUS_M;
        if rho >= PI {
            continue;
        }
        indexed.push((index, lat, lng, radius_m, rho));
    }
    indexed.sort_by(|a, b| b.4.total_cmp(&a.4).then(a.0.cmp(&b.0)));

    let mut circles = Vec::with_capacity(indexed.len());
    let mut seen = HashSet::new();
    for (_, lat, lng, radius_m, rho) in indexed {
        let key = ((lng * 1e7).round() as i64, (lat * 1e7).round() as i64);
        if !seen.insert(key) {
            continue;
        }
        circles.push(circle_at(lat, lng, radius_m, rho));
    }
    circles
}

fn circle_at(lat: f64, lng: f64, radius_m: f64, rho: f64) -> Circle {
    let lat_r = lat.to_radians();
    let lng_r = lng.to_radians();
    let (sin_lat, cos_lat) = lat_r.sin_cos();
    let (sin_lng, cos_lng) = lng_r.sin_cos();
    Circle {
        radius_m,
        center: Vec3 {
            x: cos_lat * cos_lng,
            y: cos_lat * sin_lng,
            z: sin_lat,
        },
        east: Vec3 {
            x: -sin_lng,
            y: cos_lng,
            z: 0.0,
        },
        north: Vec3 {
            x: -sin_lat * cos_lng,
            y: -sin_lat * sin_lng,
            z: cos_lat,
        },
        cos_rho: rho.cos(),
        sin_rho: rho.sin(),
    }
}

fn scan_pairs(circles: &[Circle]) -> (Vec<bool>, Vec<Vec3>, Vec<PairHit>, Vec<Option<usize>>) {
    let n = circles.len();
    let mut covered = vec![false; n];
    let mut points = Vec::new();
    let mut pairs = Vec::new();
    let mut parent: Vec<usize> = (0..n).collect();
    let mut size = vec![1usize; n];

    for i in 0..n {
        if covered[i] {
            continue;
        }
        for j in (i + 1)..n {
            if covered[j] {
                continue;
            }
            match classify_pair(&circles[i], &circles[j]) {
                PairClass::Separate => {}
                PairClass::Engulfed => covered[j] = true,
                PairClass::Intersect { plus, minus } => {
                    let plus_id = points.len();
                    points.push(plus);
                    let minus_id = points.len();
                    points.push(minus);
                    pairs.push(PairHit {
                        i,
                        j,
                        plus_id,
                        minus_id,
                    });
                    dsu_union(&mut parent, &mut size, i, j);
                }
            }
        }
    }

    let mut component = vec![None; n];
    let mut root_component = vec![None; n];
    let mut component_count = 0usize;
    for i in 0..n {
        if covered[i] {
            continue;
        }
        let root = dsu_find(&mut parent, i);
        let id = if let Some(id) = root_component[root] {
            id
        } else {
            let id = component_count;
            component_count += 1;
            root_component[root] = Some(id);
            id
        };
        component[i] = Some(id);
    }

    (covered, points, pairs, component)
}

enum PairClass {
    Separate,
    Engulfed,
    Intersect { plus: Vec3, minus: Vec3 },
}

fn classify_pair(a: &Circle, b: &Circle) -> PairClass {
    let cij = a.center.dot(b.center).clamp(-1.0, 1.0);
    let normal = a.center.cross(b.center);
    let sin_d = normal.norm_sq().sqrt();
    let delta = sin_d.atan2(cij);
    let rho_a = a.radius_m / EARTH_RADIUS_M;
    let rho_b = b.radius_m / EARTH_RADIUS_M;
    let eps = CONTAINMENT_EPS_M / EARTH_RADIUS_M;

    if delta >= rho_a + rho_b - eps {
        return PairClass::Separate;
    }
    if delta + rho_b <= rho_a + eps || delta + rho_a <= rho_b + eps {
        return PairClass::Engulfed;
    }

    let sin2d = normal.norm_sq();
    if sin2d < 1e-18 {
        return PairClass::Separate;
    }
    let sin_half = (delta / 2.0).sin();
    let one_minus_cos_d = 2.0 * sin_half * sin_half;
    let alpha = (a.cos_rho - b.cos_rho + b.cos_rho * one_minus_cos_d) / sin2d;
    let beta = (b.cos_rho - a.cos_rho + a.cos_rho * one_minus_cos_d) / sin2d;
    let gamma_sq = (1.0 - alpha * alpha - beta * beta - 2.0 * alpha * beta * cij) / sin2d;
    if gamma_sq < 1e-18 {
        return PairClass::Separate;
    }
    let gamma = gamma_sq.sqrt();
    let mid = a.center.scaled(alpha).add(b.center.scaled(beta));
    let offset = normal.scaled(gamma);
    PairClass::Intersect {
        plus: mid.add(offset).normalized(),
        minus: mid.add(offset.scaled(-1.0)).normalized(),
    }
}

fn boundary_arcs(
    circles: &[Circle],
    covered: &[bool],
    points: &[Vec3],
    pairs: &[PairHit],
) -> Vec<BoundaryArc> {
    let n = circles.len();
    let mut events = (0..n).map(|_| Vec::<CoverEvent>::new()).collect::<Vec<_>>();
    let mut base_depth = vec![0i32; n];
    for pair in pairs {
        let plus = points[pair.plus_id];
        let minus = points[pair.minus_id];
        push_covered_interval(
            &mut events[pair.i],
            &mut base_depth[pair.i],
            &circles[pair.i],
            IntervalEnds {
                a: plus,
                a_id: pair.plus_id,
                b: minus,
                b_id: pair.minus_id,
                toward: circles[pair.j].center,
            },
        );
        push_covered_interval(
            &mut events[pair.j],
            &mut base_depth[pair.j],
            &circles[pair.j],
            IntervalEnds {
                a: plus,
                a_id: pair.plus_id,
                b: minus,
                b_id: pair.minus_id,
                toward: circles[pair.i].center,
            },
        );
    }

    let mut arcs = Vec::new();
    for (index, circle_events) in events.iter_mut().enumerate() {
        if covered[index] {
            continue;
        }
        if circle_events.is_empty() {
            arcs.push(BoundaryArc {
                circle: index,
                theta_start: 0.0,
                theta_end: TAU,
                start_id: None,
                end_id: None,
            });
            continue;
        }
        circle_events.sort_by(|left, right| {
            left.theta
                .total_cmp(&right.theta)
                .then(left.delta.cmp(&right.delta))
        });
        emit_free_arcs(index, circle_events, base_depth[index], &mut arcs);
    }
    arcs
}

struct IntervalEnds {
    a: Vec3,
    a_id: usize,
    b: Vec3,
    b_id: usize,
    toward: Vec3,
}

fn push_covered_interval(
    events: &mut Vec<CoverEvent>,
    base_depth: &mut i32,
    circle: &Circle,
    ends: IntervalEnds,
) {
    let theta_a = azimuth(circle, ends.a);
    let theta_b = azimuth(circle, ends.b);
    let toward_theta = azimuth(circle, ends.toward);
    let span_ab = ccw_delta(theta_a, theta_b);
    let span_am = ccw_delta(theta_a, toward_theta);
    let (start, end, start_id, end_id) = if span_am <= span_ab {
        (theta_a, theta_b, ends.a_id, ends.b_id)
    } else {
        (theta_b, theta_a, ends.b_id, ends.a_id)
    };
    // Coverage that crosses the atan2 branch cut is already active at -pi.
    if start > end {
        *base_depth += 1;
    }
    events.push(CoverEvent {
        theta: start,
        delta: 1,
        point_id: start_id,
    });
    events.push(CoverEvent {
        theta: end,
        delta: -1,
        point_id: end_id,
    });
}

fn emit_free_arcs(
    circle: usize,
    events: &[CoverEvent],
    mut depth: i32,
    arcs: &mut Vec<BoundaryArc>,
) {
    let mut gap: Option<(f64, usize)> = None;
    let mut seam: Option<(f64, usize)> = None;
    for event in events {
        if event.delta == 1 {
            if depth == 0 {
                if let Some((gap_theta, gap_id)) = gap {
                    arcs.push(BoundaryArc {
                        circle,
                        theta_start: gap_theta,
                        theta_end: event.theta,
                        start_id: Some(gap_id),
                        end_id: Some(event.point_id),
                    });
                    gap = None;
                } else {
                    seam = Some((event.theta, event.point_id));
                }
            }
            depth += 1;
        } else {
            depth -= 1;
            if depth == 0 {
                gap = Some((event.theta, event.point_id));
            }
        }
    }
    if let (Some((gap_theta, gap_id)), Some((seam_theta, seam_id))) = (gap, seam) {
        arcs.push(BoundaryArc {
            circle,
            theta_start: gap_theta,
            theta_end: seam_theta,
            start_id: Some(gap_id),
            end_id: Some(seam_id),
        });
    }
}

fn stitch_and_sample(
    circles: &[Circle],
    points: &[Vec3],
    component: &[Option<usize>],
    arcs: &[BoundaryArc],
) -> Result<Vec<SampledRing>, ()> {
    let mut next_by_start = vec![None; points.len()];
    for (index, arc) in arcs.iter().enumerate() {
        if let Some(start_id) = arc.start_id {
            if next_by_start[start_id].is_some() {
                return Err(());
            }
            next_by_start[start_id] = Some(index);
        }
    }

    let mut rings = Vec::new();
    let mut visited = vec![false; arcs.len()];
    for start in 0..arcs.len() {
        if visited[start] {
            continue;
        }
        let comp = match component[arcs[start].circle] {
            Some(id) => id,
            None => return Err(()),
        };
        if arcs[start].start_id.is_none() {
            visited[start] = true;
            let circle = &circles[arcs[start].circle];
            let mut coords = Vec::new();
            sample_arc(circle, 0.0, TAU, &mut coords);
            close_ring(&mut coords);
            if coords.len() >= 4 {
                rings.push(SampledRing {
                    component: comp,
                    area: TAU * (1.0 - circle.cos_rho),
                    coords,
                });
            }
            continue;
        }

        let mut coords = Vec::new();
        let mut area = 0.0;
        let mut first: Option<Vec3> = None;
        let mut cursor = start;
        loop {
            if visited[cursor] {
                return Err(());
            }
            visited[cursor] = true;
            let arc = &arcs[cursor];
            let circle = &circles[arc.circle];
            let sweep = arc_sweep(arc.theta_start, arc.theta_end);
            sample_arc(circle, arc.theta_start, sweep, &mut coords);
            let (Some(start_id), Some(end_id)) = (arc.start_id, arc.end_id) else {
                return Err(());
            };
            let start_pt = points[start_id];
            let end_pt = points[end_id];
            area += sweep * (1.0 - circle.cos_rho);
            area -= tri_excess(circle.center, start_pt, end_pt);
            if let Some(origin) = first {
                area += tri_excess(origin, start_pt, end_pt);
            } else {
                first = Some(start_pt);
            }
            let next = next_by_start[end_id];
            if next == Some(start) {
                break;
            }
            cursor = next.ok_or(())?;
        }
        close_ring(&mut coords);
        if coords.len() >= 4 {
            rings.push(SampledRing {
                component: comp,
                area,
                coords,
            });
        }
    }
    if visited.iter().any(|seen| !seen) {
        return Err(());
    }
    Ok(rings)
}

fn rings_to_multipolygon(rings: Vec<SampledRing>) -> Option<MultiPolygon<f64>> {
    if rings.is_empty() {
        return None;
    }
    let component_count = rings.iter().map(|ring| ring.component).max().unwrap_or(0) + 1;
    let mut grouped = (0..component_count).map(|_| Vec::new()).collect::<Vec<_>>();
    for ring in rings {
        grouped[ring.component].push(ring);
    }

    let mut polygons = Vec::new();
    for group in grouped {
        polygons.extend(component_polygons(group));
    }
    if polygons.is_empty() {
        None
    } else {
        Some(MultiPolygon(polygons))
    }
}

fn component_polygons(mut rings: Vec<SampledRing>) -> Vec<Polygon<f64>> {
    if rings.is_empty() {
        return Vec::new();
    }
    let shell_at = rings
        .iter()
        .enumerate()
        .max_by(|(_, left), (_, right)| left.area.total_cmp(&right.area))
        .map(|(index, _)| index)
        .unwrap_or(0);
    let shell = rings.swap_remove(shell_at);
    let mut exterior = shell.coords;
    if shell.area < 0.0 {
        reverse_closed(&mut exterior);
    }
    let mut interiors = Vec::new();
    let mut extras = Vec::new();
    for ring in rings {
        if ring.area < 0.0 {
            interiors.push(to_linestring(&ring.coords));
        } else {
            extras.push(ring.coords);
        }
    }
    let mut polygons = vec![Polygon::new(to_linestring(&exterior), interiors)];
    for coords in extras {
        polygons.push(Polygon::new(to_linestring(&coords), Vec::new()));
    }
    polygons
}

fn sample_arc(circle: &Circle, theta_start: f64, sweep: f64, out: &mut Vec<[f64; 2]>) {
    if sweep <= 0.0 {
        return;
    }
    let max_step = max_chord_step(circle.radius_m);
    let min_segs = ceil_usize(MIN_POINTS_PER_TURN as f64 * sweep / TAU);
    let tol_segs = ceil_usize(sweep / max_step);
    let segs = min_segs.max(tol_segs).max(1);
    let dt = sweep / segs as f64;
    for step in 0..segs {
        let theta = theta_start + step as f64 * dt;
        out.push(lng_lat(point_on_circle(circle, theta)));
    }
}

fn max_chord_step(radius_m: f64) -> f64 {
    let ratio = (1.0 - CHORD_TOLERANCE_M / radius_m).clamp(-1.0, 1.0);
    2.0 * ratio.acos()
}

fn point_on_circle(circle: &Circle, theta: f64) -> Vec3 {
    let (sin_theta, cos_theta) = theta.sin_cos();
    let tangent = circle
        .east
        .scaled(cos_theta)
        .add(circle.north.scaled(sin_theta));
    circle
        .center
        .scaled(circle.cos_rho)
        .add(tangent.scaled(circle.sin_rho))
}

fn lng_lat(point: Vec3) -> [f64; 2] {
    let lng = point.y.atan2(point.x).to_degrees();
    let lat = point.z.clamp(-1.0, 1.0).asin().to_degrees();
    [lng, lat]
}

fn azimuth(circle: &Circle, point: Vec3) -> f64 {
    point.dot(circle.north).atan2(point.dot(circle.east))
}

fn ccw_delta(from: f64, to: f64) -> f64 {
    let mut delta = to - from;
    if delta < 0.0 {
        delta += TAU;
    }
    delta
}

fn arc_sweep(start: f64, end: f64) -> f64 {
    let delta = end - start;
    if delta.abs() < 1e-14 {
        0.0
    } else if delta < 0.0 {
        delta + TAU
    } else {
        delta
    }
}

fn tri_excess(a: Vec3, b: Vec3, c: Vec3) -> f64 {
    let triple = a.dot(b.cross(c));
    let ab = a.dot(b);
    let bc = b.dot(c);
    let ca = c.dot(a);
    2.0 * triple.atan2(1.0 + ab + bc + ca)
}

fn close_ring(coords: &mut Vec<[f64; 2]>) {
    if let (Some(first), Some(last)) = (coords.first().copied(), coords.last().copied()) {
        if first != last {
            coords.push(first);
        }
    }
}

fn reverse_closed(coords: &mut Vec<[f64; 2]>) {
    if coords.len() >= 2 {
        coords.pop();
        coords.reverse();
        if let Some(first) = coords.first().copied() {
            coords.push(first);
        }
    }
}

fn to_linestring(coords: &[[f64; 2]]) -> LineString<f64> {
    LineString(
        coords
            .iter()
            .map(|coord| Coord {
                x: coord[0],
                y: coord[1],
            })
            .collect(),
    )
}

fn ceil_usize(value: f64) -> usize {
    if value <= 0.0 || !value.is_finite() {
        0
    } else {
        value.ceil() as usize
    }
}

fn dsu_find(parent: &mut [usize], mut node: usize) -> usize {
    while parent[node] != node {
        parent[node] = parent[parent[node]];
        node = parent[node];
    }
    node
}

fn dsu_union(parent: &mut [usize], size: &mut [usize], a: usize, b: usize) {
    let mut root_a = dsu_find(parent, a);
    let mut root_b = dsu_find(parent, b);
    if root_a == root_b {
        return;
    }
    if size[root_a] < size[root_b] {
        std::mem::swap(&mut root_a, &mut root_b);
    }
    parent[root_b] = root_a;
    size[root_a] += size[root_b];
}
