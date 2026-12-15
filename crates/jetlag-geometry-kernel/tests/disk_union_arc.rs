use jetlag_geometry_kernel::geodesic::destination_point;
use jetlag_geometry_kernel::mask::{feature_contains_lng_lat, DiskSpec};
use jetlag_geometry_kernel::union_disks_arc;
use jetlag_geometry_kernel::PolygonFeature;

fn disk(lat: f64, lng: f64, radius_meters: f64) -> DiskSpec {
    DiskSpec {
        center: [lat, lng],
        radius_meters,
    }
}

fn geometry_type(feature: &PolygonFeature) -> &str {
    feature
        .geometry
        .get("type")
        .and_then(|value| value.as_str())
        .unwrap_or("")
}

fn exterior_ring(feature: &PolygonFeature) -> &Vec<serde_json::Value> {
    feature
        .geometry
        .get("coordinates")
        .and_then(|value| value.as_array())
        .and_then(|rings| rings.first())
        .and_then(|ring| ring.as_array())
        .expect("polygon exterior ring")
}

#[test]
fn empty_input_returns_none() {
    assert!(union_disks_arc(&[]).is_none());
}

#[test]
fn single_disk_is_one_ring_containing_center() {
    let lat = 53.3498;
    let lng = -6.2603;
    let feature = union_disks_arc(&[disk(lat, lng, 500.0)]).expect("single disk");

    assert_eq!(geometry_type(&feature), "Polygon");
    let ring = exterior_ring(&feature);
    assert!(ring.len() >= 4, "closed ring");
    assert_eq!(ring.first(), ring.last(), "ring closes");
    assert_eq!(
        feature
            .geometry
            .get("coordinates")
            .and_then(|value| value.as_array())
            .map(|rings| rings.len()),
        Some(1),
        "single disk is one ring"
    );
    assert!(feature_contains_lng_lat(&feature, lng, lat));
}

#[test]
fn two_overlapping_disks_form_connected_shell() {
    let lat_a = 53.3498;
    let lng_a = -6.2603;
    let (lat_b, lng_b) = destination_point((lat_a, lng_a), 800.0, 90.0);
    let feature = union_disks_arc(&[disk(lat_a, lng_a, 500.0), disk(lat_b, lng_b, 500.0)])
        .expect("overlapping union");

    assert_eq!(geometry_type(&feature), "Polygon");
    assert_eq!(
        feature
            .geometry
            .get("coordinates")
            .and_then(|value| value.as_array())
            .map(|rings| rings.len()),
        Some(1),
        "overlapping pair is one connected shell"
    );
    assert!(feature_contains_lng_lat(&feature, lng_a, lat_a));
    assert!(feature_contains_lng_lat(&feature, lng_b, lat_b));
}

#[test]
fn far_point_is_outside() {
    let lat = 53.3498;
    let lng = -6.2603;
    let feature = union_disks_arc(&[disk(lat, lng, 400.0)]).expect("disk");
    let (far_lat, far_lng) = destination_point((lat, lng), 5_000.0, 45.0);
    assert!(!feature_contains_lng_lat(&feature, far_lng, far_lat));
}

#[test]
fn nearby_equal_radius_disks_keep_exposed_lobe() {
    let lat_a = 0.0;
    let lng_a = 0.0;
    let separation_m = 8.0;
    let (lat_b, lng_b) = destination_point((lat_a, lng_a), separation_m, 90.0);
    let feature = union_disks_arc(&[disk(lat_a, lng_a, 500.0), disk(lat_b, lng_b, 500.0)])
        .expect("nearby equal-radius union");
    let single = union_disks_arc(&[disk(lat_a, lng_a, 500.0)]).expect("single disk");

    let (exposed_lat, exposed_lng) =
        destination_point((lat_a, lng_a), 500.0 + separation_m / 2.0, 90.0);
    assert!(feature_contains_lng_lat(&feature, lng_a, lat_a));
    assert!(feature_contains_lng_lat(&feature, lng_b, lat_b));
    assert!(!feature_contains_lng_lat(&single, exposed_lng, exposed_lat));
    assert!(
        feature_contains_lng_lat(&feature, exposed_lng, exposed_lat),
        "exposed lobe of the second disk must remain in the union"
    );
}

#[test]
fn nearby_one_meter_disks_keep_both_centers() {
    let lat_a = 0.0;
    let lng_a = 0.0;
    let (lat_b, lng_b) = destination_point((lat_a, lng_a), 0.8, 90.0);
    let feature = union_disks_arc(&[disk(lat_a, lng_a, 1.0), disk(lat_b, lng_b, 1.0)])
        .expect("nearby 1 m union");

    assert!(feature_contains_lng_lat(&feature, lng_a, lat_a));
    assert!(feature_contains_lng_lat(&feature, lng_b, lat_b));
}

#[test]
fn contained_disk_beside_nearby_equal_radius_pair() {
    let lat_a = 0.0;
    let lng_a = 0.0;
    let separation_m = 8.0;
    let (lat_b, lng_b) = destination_point((lat_a, lng_a), separation_m, 90.0);
    let (lat_inner, lng_inner) = destination_point((lat_a, lng_a), 50.0, 0.0);
    let feature = union_disks_arc(&[
        disk(lat_a, lng_a, 500.0),
        disk(lat_b, lng_b, 500.0),
        disk(lat_inner, lng_inner, 100.0),
    ])
    .expect("contained beside nearby equals");
    let single = union_disks_arc(&[disk(lat_a, lng_a, 500.0)]).expect("single disk");

    let (exposed_lat, exposed_lng) =
        destination_point((lat_a, lng_a), 500.0 + separation_m / 2.0, 90.0);
    assert!(feature_contains_lng_lat(&feature, lng_a, lat_a));
    assert!(feature_contains_lng_lat(&feature, lng_b, lat_b));
    assert!(feature_contains_lng_lat(&feature, lng_inner, lat_inner));
    assert!(!feature_contains_lng_lat(&single, exposed_lng, exposed_lat));
    assert!(feature_contains_lng_lat(&feature, exposed_lng, exposed_lat));
}

#[test]
fn many_disks_smoke_does_not_panic() {
    let mut disks = Vec::with_capacity(128);
    for i in 0..128 {
        let cluster = i / 64;
        let local = i % 64;
        let row = local / 8;
        let col = local % 8;
        let lat = 53.30 + f64::from(cluster) * 0.2 + f64::from(row) * 0.003;
        let lng = -6.40 + f64::from(col) * 0.004;
        disks.push(disk(lat, lng, 250.0));
    }
    assert!(union_disks_arc(&disks).is_some());
}
