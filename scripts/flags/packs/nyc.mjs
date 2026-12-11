export const COMMONS_FLAGS = {
  // NYC boroughs — https://en.wikipedia.org/wiki/Flags_of_New_York_City
  // Staten Island uses a local override (not on Commons).
  bronx: {
    commonsFile: "Flag of Borough of the Bronx.svg",
    alt: "Bronx",
  },
  brooklyn: {
    commonsFile: "Flag of Brooklyn, New York.svg",
    alt: "Brooklyn",
  },
  manhattan: {
    commonsFile: "Flag of the Borough of Manhattan.svg",
    alt: "Manhattan",
  },
  queens: {
    commonsFile: "Flag of Queens, New York.svg",
    alt: "Queens",
  },
};

export const LOCAL_OVERRIDE_CATALOG = {
  "staten-island": {
    file: "staten-island.png",
    alt: "Staten Island",
    identity: "local:staten-island",
    presentation: "flag",
  },
};
