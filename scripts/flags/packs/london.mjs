/**
 * Direct Commons files (Category:Flags of London boroughs).
 * Applied after Wikidata so real flag art wins over coat-of-arms (P94).
 * https://commons.wikimedia.org/wiki/Category:Flags_of_London_boroughs
 */
export const COMMONS_FLAGS = {
  ealing: { commonsFile: "Ealing Flag.png", alt: "Ealing" },
  bexley: {
    commonsFile: "Flag of the Borough of Bexley.gif",
    alt: "Bexley",
  },
  hackney: {
    commonsFile: "Flag of the London Borough of Hackney.svg",
    alt: "Hackney",
  },
  haringey: {
    commonsFile: "Flag of the London Borough of Haringey.svg",
    alt: "Haringey",
  },
  havering: {
    commonsFile: "Flag of the London Borough of Havering.svg",
    alt: "Havering",
  },
  islington: {
    commonsFile: "Flag of the London Borough of Islington.svg",
    alt: "Islington",
  },
  "kingston-upon-thames": {
    commonsFile: "Flag of the London Borough of Kingston-upon-Thames.svg",
    alt: "Kingston Upon Thames",
  },
  sutton: {
    commonsFile: "Flag of the Borough of Sutton.jpg",
    alt: "Sutton",
  },
  "city-of-westminster": {
    commonsFile: "Flag of Westminster.png",
    alt: "City Of Westminster",
  },
};

export const WIKIDATA = {
  // London boroughs (P41 flag, else P94 arms). Redbridge has neither.
  "barking-and-dagenham": { qid: "Q205358", alt: "Barking And Dagenham" },
  barnet: { qid: "Q151048", alt: "Barnet" },
  bexley: { qid: "Q207208", alt: "Bexley" },
  brent: { qid: "Q207201", alt: "Brent" },
  bromley: { qid: "Q208201", alt: "Bromley" },
  camden: { qid: "Q202088", alt: "Camden" },
  "city-of-london": { qid: "Q23311", alt: "City Of London" },
  "city-of-westminster": { qid: "Q179351", alt: "City Of Westminster" },
  croydon: { qid: "Q26888", alt: "Croydon" },
  ealing: { qid: "Q207218", alt: "Ealing" },
  enfield: { qid: "Q210531", alt: "Enfield" },
  greenwich: { qid: "Q693450", alt: "Greenwich" },
  hackney: { qid: "Q205679", alt: "Hackney" },
  "hammersmith-and-fulham": {
    qid: "Q40478",
    alt: "Hammersmith And Fulham",
  },
  haringey: { qid: "Q213560", alt: "Haringey" },
  harrow: { qid: "Q210476", alt: "Harrow" },
  havering: { qid: "Q215038", alt: "Havering" },
  hillingdon: { qid: "Q205690", alt: "Hillingdon" },
  hounslow: { qid: "Q214162", alt: "Hounslow" },
  islington: { qid: "Q205817", alt: "Islington" },
  "kensington-and-chelsea": {
    qid: "Q188801",
    alt: "Kensington And Chelsea",
  },
  "kingston-upon-thames": { qid: "Q32508", alt: "Kingston Upon Thames" },
  lambeth: { qid: "Q202059", alt: "Lambeth" },
  lewisham: { qid: "Q215030", alt: "Lewisham" },
  merton: { qid: "Q32504", alt: "Merton" },
  newham: { qid: "Q208139", alt: "Newham" },
  // redbridge Q208955: no P41/P94 — omit
  "richmond-upon-thames": { qid: "Q32515", alt: "Richmond Upon Thames" },
  southwark: { qid: "Q730706", alt: "Southwark" },
  sutton: { qid: "Q320378", alt: "Sutton" },
  "tower-hamlets": { qid: "Q208152", alt: "Tower Hamlets" },
  "waltham-forest": { qid: "Q40608", alt: "Waltham Forest" },
  wandsworth: { qid: "Q210563", alt: "Wandsworth" },
};

export const LOCAL_OVERRIDE_CATALOG = {
  redbridge: {
    file: "redbridge.png",
    alt: "Redbridge",
    identity: "local:redbridge",
    presentation: "cutout",
  },
};
