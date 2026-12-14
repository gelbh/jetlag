import { describe, expect, it } from "vitest";
import { BUNDLED_PRESET_FLAG_ASSETS } from "./bundledPresetFlagAssets.generated";
import {
  flagIdentityForSegmentId,
  flagMarkForBundledPresetId,
  flagMarkForHierarchySegmentId,
  flagMarkForSegmentRow,
} from "./bundledPresetFlags";
import { AUSTRALIA_STATE_PRESETS } from "./packs/australia/presets";
import { SWISS_CANTON_IDS } from "./packs/swiss/presets";

describe("bundledPresetFlags", () => {
  it("uses local regional flags for Kansai and Kantō", () => {
    expect(flagMarkForHierarchySegmentId("region-kansai")?.alt).toBe("Kansai");
    expect(flagMarkForHierarchySegmentId("region-kanto")?.alt).toBe("Kantō");
    expect(BUNDLED_PRESET_FLAG_ASSETS["region-kanto"].source).toMatch(/^local:/);
  });

  it("uses Osaka Prefecture and Osaka City as distinct marks", () => {
    expect(flagMarkForHierarchySegmentId("prefecture-osaka")?.alt).toBe("Osaka Prefecture");
    expect(flagMarkForHierarchySegmentId("metro-osaka")?.identity).toMatch(/osaka/i);
    expect(flagMarkForHierarchySegmentId("prefecture-osaka")?.identity).not.toBe(
      flagMarkForHierarchySegmentId("metro-osaka")?.identity,
    );
  });

  it("uses FlagCDN-backed assets for countries", () => {
    expect(flagMarkForHierarchySegmentId("country-ireland")?.src).toBe(
      "/region-flags/global/countries/country-ireland.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-ireland"].source).toMatch(/^flagcdn:/);
  });

  it("uses Wikidata-backed assets for cities and states", () => {
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-nyc"].source).toMatch(/^wikidata:Q60:P41$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["state-ny"].source).toMatch(/^wikidata:Q1384:P41$/);
  });

  it("uses local overrides for Portland Maine and Prince Rupert", () => {
    expect(flagMarkForHierarchySegmentId("metro-portland-maine")?.identity).toBe(
      "local:portland-maine",
    );
    expect(flagMarkForHierarchySegmentId("metro-prince-rupert")?.identity).toBe(
      "local:prince-rupert",
    );
  });

  it("uses regional org flags for North America and Asia continents", () => {
    expect(flagMarkForHierarchySegmentId("continent-north-america")?.alt).toBe(
      "Organization of American States",
    );
    expect(flagMarkForHierarchySegmentId("continent-asia")?.alt).toBe("ASEAN");
    expect(BUNDLED_PRESET_FLAG_ASSETS["continent-north-america"].source).toMatch(
      /^wikidata:Q123759:/,
    );
  });

  it("uses a local override for the Oceania continent mark", () => {
    expect(flagMarkForHierarchySegmentId("continent-oceania")?.alt).toBe("Oceania");
    expect(flagMarkForHierarchySegmentId("continent-oceania")?.src).toBe(
      "/region-flags/global/continents/continent-oceania.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["continent-oceania"].source).toBe(
      "local:continent-oceania.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["continent-oceania"].identity).toBe("local:oceania");
  });

  it("uses a city/metro's own mark on matching leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:nyc")?.src).toBe(
      "/region-flags/global/metros/metro-nyc.png",
    );
    expect(flagMarkForBundledPresetId("bundled:southampton")?.src).toBe(
      "/region-flags/global/metros/metro-southampton.png",
    );
  });

  it("does not reuse parent flags on leaves without their own mark", () => {
    expect(flagMarkForBundledPresetId("bundled:portland-maine-district-1")).toBeNull();
    expect(flagMarkForBundledPresetId("bundled:southampton-bargate")).toBeNull();
  });

  it("uses Wikidata marks for Hampshire and Southampton hierarchy segments", () => {
    expect(BUNDLED_PRESET_FLAG_ASSETS["county-hampshire"].source).toMatch(/^wikidata:Q23204:/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-southampton"].source).toMatch(/^wikidata:Q79848:/);
    expect(flagMarkForHierarchySegmentId("county-hampshire")?.alt).toBe("Hampshire");
    expect(flagMarkForHierarchySegmentId("metro-southampton")?.alt).toBe("Southampton");
  });

  it("ships distinct flag or coat marks for every Brussels preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:brussels")?.src).toBe(
      "/region-flags/global/metros/metro-brussels.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-belgium"].source).toMatch(/^flagcdn:be$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-brussels"].source).toMatch(/^wikidata:Q240:/);
    for (const commune of [
      "anderlecht",
      "auderghem",
      "berchem-sainte-agathe",
      "bruxelles",
      "etterbeek",
      "evere",
      "forest",
      "ganshoren",
      "ixelles",
      "jette",
      "koekelberg",
      "molenbeek-saint-jean",
      "saint-gilles",
      "saint-josse-ten-noode",
      "schaerbeek",
      "uccle",
      "watermael-boitsfort",
      "woluwe-saint-lambert",
      "woluwe-saint-pierre",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:brussels-${commune}`);
      expect(mark, commune).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/brussels/${commune}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Brisbane preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:brisbane")?.src).toBe(
      "/region-flags/global/metros/metro-brisbane.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-au"].source).toMatch(/^flagcdn:au$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["state-qld"].source).toMatch(/^wikidata:Q36074:/);
    for (const ward of [
      "bracken-ridge",
      "calamvale",
      "central",
      "chandler",
      "coorparoo",
      "deagon",
      "doboy",
      "enoggera",
      "forest-lake",
      "hamilton",
      "holland-park",
      "jamboree",
      "macgregor",
      "marchant",
      "mcdowall",
      "moorooka",
      "morningside",
      "northgate",
      "paddington",
      "pullenvale",
      "runcorn",
      "tennyson",
      "the-gabba",
      "the-gap",
      "walter-taylor",
      "wynnum-manly",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:brisbane-${ward}`);
      expect(mark, ward).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/brisbane/${ward}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Singapore preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:singapore")?.src).toBe(
      "/region-flags/global/metros/metro-singapore.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-singapore"].source).toMatch(/^flagcdn:sg$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-singapore"].source).toMatch(/^wikidata:Q334:/);
    for (const planningArea of [
      "ang-mo-kio",
      "bedok",
      "bishan",
      "boon-lay",
      "bukit-batok",
      "bukit-merah",
      "bukit-panjang",
      "bukit-timah",
      "central-water-catchment",
      "changi",
      "changi-bay",
      "choa-chu-kang",
      "clementi",
      "downtown-core",
      "geylang",
      "hougang",
      "jurong-east",
      "jurong-west",
      "kallang",
      "lim-chu-kang",
      "mandai",
      "marina-east",
      "marina-south",
      "marine-parade",
      "museum",
      "newton",
      "north-eastern-islands",
      "novena",
      "orchard",
      "outram",
      "pasir-ris",
      "paya-lebar",
      "pioneer",
      "punggol",
      "queenstown",
      "river-valley",
      "rochor",
      "seletar",
      "sembawang",
      "sengkang",
      "serangoon",
      "simpang",
      "singapore-river",
      "southern-islands",
      "straits-view",
      "sungei-kadut",
      "tampines",
      "tanglin",
      "tengah",
      "toa-payoh",
      "tuas",
      "western-islands",
      "western-water-catchment",
      "woodlands",
      "yishun",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:singapore-${planningArea}`);
      expect(mark, planningArea).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/singapore/${planningArea}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Wrocław preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:wroclaw")?.src).toBe(
      "/region-flags/global/metros/metro-wroclaw.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-poland"].source).toMatch(/^flagcdn:pl$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-wroclaw"].source).toMatch(/^wikidata:Q1799:/);
    for (const dzielnica of [
      "stare-miasto",
      "przedmiescie-swidnickie",
      "szczepin",
      "nadodrze",
      "kleczkow",
      "olbin",
      "plac-grunwaldzki",
      "zacisze-zalesie-szczytniki",
      "biskupin-sepolno-dabie-bartoszowice",
      "przedmiescie-olawskie",
      "tarnogaj",
      "huby",
      "powstancow-slaskich",
      "gaj",
      "borek",
      "ksieze",
      "brochow",
      "bienkowice",
      "jagodno",
      "otaszyn",
      "krzyki-partynice",
      "klecina",
      "pilczyce-kozanow-popowice-pn",
      "gadow-popowice-pld",
      "muchobor-maly",
      "gajowice",
      "grabiszyn-grabiszynek",
      "oporow",
      "muchobor-wielki",
      "nowy-dwor",
      "kuzniki",
      "zerniki",
      "jerzmanowo-jarnoltow-strachowice-osiniec",
      "lesnica",
      "maslice",
      "pracze-odrzanskie",
      "karowice-rozanka",
      "kowale",
      "strachocin-swojczyce-wojnow",
      "psie-pole-zawidawie",
      "pawlowice",
      "soltysowice",
      "polanowice-poswietne-ligota",
      "widawa",
      "lipa-piotrowska",
      "swiniary",
      "osobowice-redzin",
      "wojszyce",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:wroclaw-${dzielnica}`);
      expect(mark, dzielnica).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/wroclaw/${dzielnica}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Amsterdam preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:amsterdam")?.src).toBe(
      "/region-flags/global/metros/metro-amsterdam.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-netherlands"].source).toMatch(/^flagcdn:nl$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-amsterdam"].source).toMatch(/^wikidata:Q9899:/);
    for (const stadsdeel of [
      "ams-centrum",
      "ams-westpoort",
      "ams-west",
      "ams-nieuw-west",
      "ams-zuid",
      "ams-oost",
      "ams-noord",
      "ams-zuidoost",
      "ams-weesp",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:amsterdam-${stadsdeel}`);
      expect(mark, stadsdeel).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/amsterdam/${stadsdeel}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Utrecht preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:utrecht")?.src).toBe(
      "/region-flags/global/metros/metro-utrecht.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-netherlands"].source).toMatch(/^flagcdn:nl$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-utrecht"].source).toMatch(/^wikidata:Q803:/);
    for (const wijk of [
      "west",
      "noordwest",
      "overvecht",
      "noordoost",
      "oost",
      "binnenstad",
      "zuid",
      "zuidwest",
      "leidsche-rijn",
      "vleuten-de-meern",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:utrecht-${wijk}`);
      expect(mark, wijk).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/utrecht/${wijk}.png`);
    }
  });

  it("ships distinct flag or coat marks for every Berlin preset leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:berlin")?.src).toBe(
      "/region-flags/global/metros/metro-berlin.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-germany"].source).toMatch(/^flagcdn:de$/);
    expect(BUNDLED_PRESET_FLAG_ASSETS["metro-berlin"].source).toMatch(/^wikidata:Q64:/);
    for (const bezirk of [
      "mitte",
      "friedrichshain-kreuzberg",
      "pankow",
      "charlottenburg-wilmersdorf",
      "spandau",
      "steglitz-zehlendorf",
      "tempelhof-schoeneberg",
      "neukoelln",
      "treptow-koepenick",
      "marzahn-hellersdorf",
      "lichtenberg",
      "reinickendorf",
    ] as const) {
      const mark = flagMarkForBundledPresetId(`bundled:berlin-${bezirk}`);
      expect(mark, bezirk).not.toBeNull();
      expect(mark?.src).toBe(`/region-flags/berlin/${bezirk}.png`);
    }
  });

  it("uses Osaka ward flower marks on ward leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:osaka-ward-27127")?.src).toBe(
      "/region-flags/osaka/wards/ward-27127.png",
    );
    expect(flagMarkForBundledPresetId("bundled:osaka-ward-27113")?.alt).toBe("Nishi-Yodogawa");
  });

  it("uses local flags for Prince Rupert and Portland Maine", () => {
    expect(flagMarkForBundledPresetId("bundled:prince-rupert")?.src).toBe(
      "/region-flags/global/metros/metro-prince-rupert.png",
    );
    expect(flagMarkForBundledPresetId("bundled:portland-maine")?.src).toBe(
      "/region-flags/global/metros/metro-portland-maine.png",
    );
  });

  it("uses NYC borough flags on borough leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:nyc-brooklyn")?.src).toBe(
      "/region-flags/nyc/brooklyn.png",
    );
    expect(flagMarkForBundledPresetId("bundled:nyc-manhattan")?.alt).toBe("Manhattan");
    expect(flagMarkForBundledPresetId("bundled:nyc-bronx")?.src).toBe(
      "/region-flags/nyc/bronx.png",
    );
    expect(flagMarkForBundledPresetId("bundled:nyc-staten-island")?.src).toBe(
      "/region-flags/nyc/staten-island.png",
    );
  });

  it("uses Dublin local-authority flags on council leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:dublin-city")?.src).toBe(
      "/region-flags/dublin/dcc.png",
    );
    expect(flagMarkForBundledPresetId("bundled:dublin-fingal")?.alt).toBe("Fingal County Council");
    expect(flagMarkForBundledPresetId("bundled:dublin-south-dublin")?.src).toBe(
      "/region-flags/dublin/sdcc.png",
    );
    expect(flagMarkForBundledPresetId("bundled:dublin-dlr")?.alt).toBe("Dún Laoghaire–Rathdown");
  });

  it("uses Tokyo special-ward flags on ward leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:tokyo-ward-13113")?.alt).toBe("Shibuya");
    expect(flagMarkForBundledPresetId("bundled:tokyo-ward-13104")?.src).toBe(
      "/region-flags/tokyo/wards/ward-13104.png",
    );
  });

  it("uses London borough marks on borough leaves", () => {
    expect(flagMarkForBundledPresetId("bundled:london-hackney")?.src).toBe(
      "/region-flags/london/hackney.png",
    );
    expect(flagMarkForBundledPresetId("bundled:london-camden")?.src).toBe(
      "/region-flags/london/camden.png",
    );
    expect(flagMarkForBundledPresetId("bundled:london-redbridge")?.src).toBe(
      "/region-flags/london/redbridge.png",
    );
  });

  it("keeps county Dublin colours on the county leaf", () => {
    expect(flagMarkForBundledPresetId("bundled:dublin-county")?.src).toBe(
      "/region-flags/dublin/county-dublin.png",
    );
  });

  it("dedupes the same Commons flag to the topmost segment only", () => {
    expect(flagIdentityForSegmentId("canton-lucerne")).toBe(
      flagIdentityForSegmentId("lucerne-metro"),
    );
    expect(flagMarkForSegmentRow("canton-lucerne", [])).not.toBeNull();
    expect(flagMarkForSegmentRow("lucerne-metro", ["canton-lucerne"])).toBeNull();
    expect(flagMarkForSegmentRow("zurich-city", ["canton-zurich"])).toBeNull();
  });

  it("resolves flags for all Swiss canton segments", () => {
    expect(flagMarkForHierarchySegmentId("canton-zurich")?.src).toBe(
      "/region-flags/switzerland/cantons/canton-zurich.png",
    );
    for (const cantonId of SWISS_CANTON_IDS) {
      expect(flagMarkForSegmentRow(`canton-${cantonId}`, [])).not.toBeNull();
    }
  });

  it("resolves flags for Australia country and state/territory segments", () => {
    expect(flagMarkForHierarchySegmentId("country-au")?.src).toBe(
      "/region-flags/global/countries/country-au.png",
    );
    expect(BUNDLED_PRESET_FLAG_ASSETS["country-au"].source).toMatch(/^flagcdn:au$/);
    expect(flagMarkForBundledPresetId("bundled:australia")?.src).toBe(
      "/region-flags/global/countries/country-au.png",
    );
    for (const state of AUSTRALIA_STATE_PRESETS) {
      const segmentId = `state-${state.id}`;
      expect(flagMarkForSegmentRow(segmentId, ["continent-oceania", "country-au"])).not.toBeNull();
      expect(flagMarkForBundledPresetId(`bundled:australia-${state.id}`)?.src).toBe(
        `/region-flags/global/states/${segmentId}.png`,
      );
    }
  });

  it("stores every flag src under a pack path", () => {
    for (const [id, asset] of Object.entries(BUNDLED_PRESET_FLAG_ASSETS)) {
      expect(asset.src.startsWith("/region-flags/"), id).toBe(true);
      expect(asset.src, id).toMatch(/^\/region-flags\/.+\//);
      expect(asset.src.endsWith(`/${id}.png`), id).toBe(true);
    }
  });

  it("nests Île-de-France hierarchy flags under catalog pack paths", () => {
    expect(flagMarkForHierarchySegmentId("country-france")?.src).toBe(
      "/region-flags/global/countries/country-france.png",
    );
    expect(flagMarkForHierarchySegmentId("region-ile-de-france")?.src).toBe(
      "/region-flags/global/regions/region-ile-de-france.png",
    );
    expect(flagMarkForBundledPresetId("bundled:ile-de-france")?.src).toBe(
      "/region-flags/global/regions/region-ile-de-france.png",
    );
    expect(flagMarkForHierarchySegmentId("departement-75")?.src).toBe(
      "/region-flags/ile-de-france/departement-75.png",
    );
    expect(flagMarkForHierarchySegmentId("arrondissement-1")?.src).toBe(
      "/region-flags/paris/arrondissement-1.png",
    );
    expect(flagMarkForBundledPresetId("bundled:ile-de-france-75-1")?.src).toBe(
      "/region-flags/paris/arrondissement-1.png",
    );
  });
});
