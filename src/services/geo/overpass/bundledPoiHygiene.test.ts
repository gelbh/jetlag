import { describe, expect, it } from "vitest";
import {
  dedupeBundledPoiPlaces,
  isEligibleBundledPoi,
  normalizeBundledPoiName,
} from "./bundledPoiHygiene";

describe("bundledPoiHygiene", () => {
  it("normalizes park suffix noise and typos", () => {
    expect(normalizeBundledPoiName("Deering Oaks Park", "park")).toBe("deering oaks");
    expect(normalizeBundledPoiName("Boothby Sqaure", "park")).toBe("boothby");
  });

  it("rejects non-park street and facility names", () => {
    expect(
      isEligibleBundledPoi({ id: "pme:1", name: "Douglas St", lat: 43.66, lng: -70.26 }, "park"),
    ).toBe(false);
    expect(
      isEligibleBundledPoi({ id: "pme:2", name: "Hadlock Field", lat: 43.66, lng: -70.26 }, "park"),
    ).toBe(false);
    expect(
      isEligibleBundledPoi({ id: "pme:3", name: "Openspace", lat: 43.66, lng: -70.26 }, "park"),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q6550921", name: "Lincoln Park", lat: 43.66, lng: -70.26 },
        "park",
      ),
    ).toBe(true);
  });

  it("dedupes exact duplicate names preferring wikidata ids", () => {
    const places = dedupeBundledPoiPlaces(
      [
        { id: "Q6550921", name: "Lincoln Park", lat: 43.6597, lng: -70.255 },
        { id: "Q123", name: "Lincoln Park", lat: 43.6598, lng: -70.2551 },
      ],
      "park",
    );
    expect(places).toHaveLength(1);
    expect(places[0]?.id).toBe("Q6550921");
  });

  it("dedupes fuzzy near-dupes within 150 m", () => {
    const places = dedupeBundledPoiPlaces(
      [
        {
          id: "Q7156907",
          name: "Payson Park",
          lat: 43.6814,
          lng: -70.2675,
        },
        {
          id: "pme:openspace:1",
          name: "Edward Payson Park",
          lat: 43.6815,
          lng: -70.2676,
        },
        {
          id: "Q5250967",
          name: "Deering Oaks Park",
          lat: 43.659,
          lng: -70.2708,
        },
        {
          id: "pme:openspace:2",
          name: "Deering Oaks",
          lat: 43.6591,
          lng: -70.2709,
        },
      ],
      "park",
    );

    expect(places.map((place) => place.name)).toEqual(["Payson Park", "Deering Oaks Park"]);
  });

  it("rejects park junk and keeps legitimate named parks", () => {
    const reject = (name: string) =>
      isEligibleBundledPoi({ id: "Q1", name, lat: 43.66, lng: -70.26 }, "park");

    expect(reject("Boothby Square")).toBe(false);
    expect(reject("Waterglade Industrial Park")).toBe(false);
    expect(reject("Neal Dow Memorial")).toBe(false);
    expect(reject("Outdoor Gym at Pier")).toBe(false);
    expect(reject("Deering Oaks Park")).toBe(true);
    expect(reject("Tompkins Square Park")).toBe(true);
    expect(reject("Phoenix Park")).toBe(true);
    expect(reject("Gantry Plaza State Park")).toBe(true);
    expect(reject("Aquarium de Paris")).toBe(false);
  });

  it("rejects wading pools, historical inlets, and Pools on the Park", () => {
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "Wynnum Wading Pool", lat: -27.44, lng: 153.17 },
        "body_of_water",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q2", name: "Baxter Creek Inlet (historical)", lat: -38.2, lng: 145.1 },
        "body_of_water",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q15267452", name: "Pools on the Park", lat: 51.45, lng: -0.19 },
        "body_of_water",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q3", name: "Round Pond", lat: 51.505, lng: -0.184 },
        "body_of_water",
      ),
    ).toBe(true);
  });

  it("rejects known closed museum QIDs", () => {
    expect(
      isEligibleBundledPoi(
        {
          id: "Q3062726",
          name: "Musée d'ethnographie du Trocadéro",
          lat: 48.862778,
          lng: 2.288611,
        },
        "museum",
      ),
    ).toBe(false);
  });

  it("rejects hospital clinics and keeps major hospitals", () => {
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "Blackrock Clinic", lat: 53.3, lng: -6.2 },
        "hospital",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q2", name: "Great Ormond Street Hospital", lat: 51.5, lng: -0.12 },
        "hospital",
      ),
    ).toBe(true);
  });

  it("rejects German former hospital names and keeps former-language museum names", () => {
    expect(
      isEligibleBundledPoi(
        {
          id: "Q49279852",
          name: "Ehemaliges Park-Krankenhaus Leipzig-Dösen",
          lat: 51.29183,
          lng: 12.42773,
        },
        "hospital",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "Ehemalige Klinik am Park", lat: 51.3, lng: 12.4 },
        "hospital",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        {
          id: "Q2",
          name: "Ehemaliges Park-Krankenhaus Leipzig-Dösen",
          lat: 51.29183,
          lng: 12.42773,
        },
        "museum",
      ),
    ).toBe(true);
  });

  it("rejects museum noise and keeps named museums", () => {
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "Irish Film Archive", lat: 53.34, lng: -6.25 },
        "museum",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi({ id: "Q2", name: "Science Gallery", lat: 53.34, lng: -6.25 }, "museum"),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q3", name: "Metropolitan Museum of Art", lat: 40.78, lng: -73.96 },
        "museum",
      ),
    ).toBe(true);
    expect(
      isEligibleBundledPoi(
        { id: "Q4", name: "Guinness Storehouse", lat: 53.34, lng: -6.29 },
        "museum",
      ),
    ).toBe(true);
  });

  it("rejects private airfields and keeps commercial airports", () => {
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "Morris Park Aerodrome", lat: 40.85, lng: -73.85 },
        "commercial_airport",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q2", name: "London Heathrow Airport", lat: 51.47, lng: -0.45 },
        "commercial_airport",
      ),
    ).toBe(true);
  });

  it("rejects zoo noise and keeps named zoos", () => {
    expect(
      isEligibleBundledPoi({ id: "Q1", name: "Hillside Petting Zoo", lat: 40.7, lng: -74 }, "zoo"),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q2", name: "Sunny Farm Animal Shelter", lat: 40.7, lng: -74 },
        "zoo",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi({ id: "Q3", name: "Bronx Zoo", lat: 40.85, lng: -73.87 }, "zoo"),
    ).toBe(true);
    expect(
      isEligibleBundledPoi(
        { id: "Q96605529", name: "gare embarcadère de Sceaux", lat: 48.77, lng: 2.3 },
        "zoo",
      ),
    ).toBe(false);
  });

  it("rejects French business parks, former facilities, and non-water aqueduct labels", () => {
    expect(
      isEligibleBundledPoi(
        { id: "Q1", name: "parc d'activités de Courtabœuf", lat: 48.6, lng: 2.2 },
        "park",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q1b", name: "parc d’activités de Courtabœuf", lat: 48.6, lng: 2.2 },
        "park",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        {
          id: "Q2",
          name: "Parc International d'Entreprises de Val d'Europe",
          lat: 48.85,
          lng: 2.78,
        },
        "park",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q3", name: "Ancien hôpital Beaujon", lat: 48.88, lng: 2.3 },
        "hospital",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q4", name: "Former Gare de Champlan", lat: 48.7, lng: 2.3 },
        "rail_station",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q5", name: "Théâtre de Poséidon", lat: 49.09, lng: 2.57 },
        "aquarium",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q6", name: "Eaux de Belleville", lat: 48.87, lng: 2.38 },
        "body_of_water",
      ),
    ).toBe(false);
    expect(
      isEligibleBundledPoi(
        { id: "Q7", name: "Parc des Buttes-Chaumont", lat: 48.88, lng: 2.38 },
        "park",
      ),
    ).toBe(true);
    expect(
      isEligibleBundledPoi(
        { id: "Q3162488", name: "jardin de la Gare-de-Charonne", lat: 48.85, lng: 2.4 },
        "park",
      ),
    ).toBe(true);
    expect(
      isEligibleBundledPoi(
        { id: "Q3162507", name: "jardin de la gare de Reuilly", lat: 48.84, lng: 2.39 },
        "park",
      ),
    ).toBe(true);
    expect(
      isEligibleBundledPoi(
        {
          id: "Q107263451",
          name: "Former Bären Inn and present village museum",
          lat: 46.89,
          lng: 7.63,
        },
        "museum",
      ),
    ).toBe(true);
  });

  it("keeps distant same-name museums after exact-name dedupe", () => {
    const places = dedupeBundledPoiPlaces(
      [
        { id: "Q650519", name: "Musée Rodin", lat: 48.8553, lng: 2.3158 },
        { id: "Q14912870", name: "Musée Rodin", lat: 48.8148, lng: 2.2516 },
      ],
      "museum",
    );
    expect(places.map((place) => place.id).sort()).toEqual(["Q14912870", "Q650519"]);
  });

  it("keeps distant rail stations that share a name", () => {
    const places = dedupeBundledPoiPlaces(
      [
        { id: "Q1", name: "Jamaica", lat: 40.7, lng: -73.8 },
        { id: "Q2", name: "Jamaica", lat: 40.75, lng: -73.85 },
      ],
      "rail_station",
    );
    expect(places).toHaveLength(2);
  });

  it("collapses punctuation so St. matches St", () => {
    expect(normalizeBundledPoiName("St. Patrick's University Hospital", "hospital")).toBe(
      normalizeBundledPoiName("St Patrick's University Hospital", "hospital"),
    );
  });

  it("collapses ampersand to and", () => {
    expect(normalizeBundledPoiName("London Toy & Model Museum", "museum")).toBe(
      normalizeBundledPoiName("London Toy and Model Museum", "museum"),
    );
  });

  it("dedupes St. vs St hospital pair within 150 m preferring Q id", () => {
    const places = dedupeBundledPoiPlaces(
      [
        {
          id: "pack:hospital:1",
          name: "St Patrick's University Hospital",
          lat: 53.336,
          lng: -6.29,
        },
        {
          id: "Q7588363",
          name: "St. Patrick's University Hospital",
          lat: 53.3361,
          lng: -6.2901,
        },
      ],
      "hospital",
    );
    expect(places).toHaveLength(1);
    expect(places[0]?.id).toBe("Q7588363");
  });

  it("dedupes & vs and museum pair within 150 m", () => {
    const places = dedupeBundledPoiPlaces(
      [
        {
          id: "pack:museum:1",
          name: "London Toy and Model Museum",
          lat: 51.511,
          lng: -0.18,
        },
        {
          id: "Q1234567",
          name: "London Toy & Model Museum",
          lat: 51.5111,
          lng: -0.1801,
        },
      ],
      "museum",
    );
    expect(places).toHaveLength(1);
  });
});
