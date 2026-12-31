export const FLAGCDN = {
  "continent-europe": { code: "eu", alt: "European Union" },
  "country-ireland": { code: "ie", alt: "Ireland" },
  "country-uk": { code: "gb", alt: "United Kingdom" },
  "region-england": { code: "gb-eng", alt: "England" },
  "country-switzerland": { code: "ch", alt: "Switzerland" },
  "country-usa": { code: "us", alt: "United States" },
  "country-canada": { code: "ca", alt: "Canada" },
  "country-japan": { code: "jp", alt: "Japan" },
  "country-au": { code: "au", alt: "Australia" },
  "country-belgium": { code: "be", alt: "Belgium" },
  "country-france": { code: "fr", alt: "France" },
  "country-germany": { code: "de", alt: "Germany" },
  "country-singapore": { code: "sg", alt: "Singapore" },
  "country-netherlands": { code: "nl", alt: "Netherlands" },
  "country-poland": { code: "pl", alt: "Poland" },
};

/**
 * Continental stand-ins from regional orgs (no official continent flags).
 * OAS covers the Americas; ASEAN covers Southeast Asia (best available marks).
 * Oceania uses the hand catalog (`continent-oceania`) - PIF Commons SVG was deleted.
 */
export const REGION_ORG = {
  "continent-north-america": {
    qid: "Q123759",
    alt: "Organization of American States",
    // Fallback Commons path if SPARQL P41 is missing.
    commonsFile: "Flag of the Organization of American States.svg",
  },
  "continent-asia": {
    qid: "Q7768",
    alt: "ASEAN",
    commonsFile: "ASEAN Flag (1994).svg",
  },
};

/**
 * Wikidata QIDs for admin1 + settlement + Tokyo wards + London boroughs.
 * Keys match hierarchy segment id or preset subregionId.
 * Only kept when P41 or P94 resolves to a distinct image.
 */
export const WIKIDATA = {
  "state-ny": { qid: "Q1384", alt: "New York" },
  "state-me": { qid: "Q724", alt: "Maine" },
  "state-nsw": { qid: "Q3224", alt: "New South Wales" },
  "state-vic": { qid: "Q36687", alt: "Victoria" },
  "state-qld": { qid: "Q36074", alt: "Queensland" },
  "state-sa": { qid: "Q35715", alt: "South Australia" },
  "state-wa": { qid: "Q3206", alt: "Western Australia" },
  "state-tas": { qid: "Q34366", alt: "Tasmania" },
  "state-nt": { qid: "Q3235", alt: "Northern Territory" },
  "state-act": { qid: "Q3258", alt: "Australian Capital Territory" },
  "province-bc": { qid: "Q1973", alt: "British Columbia" },
  "county-hampshire": { qid: "Q23204", alt: "Hampshire" },
  "metro-london": { qid: "Q23306", alt: "Greater London" },
  "metro-nyc": { qid: "Q60", alt: "New York City" },
  "metro-tokyo": { qid: "Q1490", alt: "Tokyo" },
  "metro-osaka": { qid: "Q35765", alt: "Osaka City" },
  "metro-paris": { qid: "Q90", alt: "Paris" },
  "metro-portland-maine": { qid: "Q49201", alt: "Portland" },
  "metro-prince-rupert": { qid: "Q1015639", alt: "Prince Rupert" },
  "metro-southampton": { qid: "Q79848", alt: "Southampton" },
  "region-brussels-capital": { qid: "Q240", alt: "Brussels-Capital Region" },
  "metro-brussels": { qid: "Q240", alt: "Brussels" },
  "metro-brisbane": { qid: "Q34932", alt: "Brisbane" },
  "metro-berlin": { qid: "Q64", alt: "Berlin" },
  "metro-singapore": { qid: "Q334", alt: "Singapore" },
  "metro-amsterdam": { qid: "Q9899", alt: "Amsterdam" },
  "metro-utrecht": { qid: "Q803", alt: "Utrecht" },
  "metro-wroclaw": { qid: "Q1799", alt: "Wrocław" },
  "metro-leipzig": { qid: "Q2079", alt: "Leipzig" },
};

/**
 * Hand-authored overrides (checked into scripts/flags/flag-overrides/).
 * presentation: "flag" keeps opaque field colours; "cutout" punches near-white to alpha.
 */
export const LOCAL_OVERRIDE_CATALOG = {
  "region-kansai": {
    file: "region-kansai.png",
    alt: "Kansai",
    identity: "local:kansai-region",
    presentation: "flag",
  },
  "region-kanto": {
    file: "region-kanto.png",
    alt: "Kantō",
    identity: "local:kanto-region",
    presentation: "flag",
  },
  "metro-prince-rupert": {
    file: "metro-prince-rupert.png",
    alt: "Prince Rupert",
    identity: "local:prince-rupert",
    presentation: "flag",
  },
  "metro-portland-maine": {
    file: "metro-portland-maine.png",
    alt: "Portland",
    identity: "local:portland-maine",
    presentation: "flag",
  },
  "continent-oceania": {
    file: "continent-oceania.png",
    alt: "Oceania",
    identity: "local:oceania",
    presentation: "flag",
  },
};
