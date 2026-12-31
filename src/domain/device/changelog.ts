export const APP_VERSION = "1.13.2";

export interface ChangelogEntry {
  version: string;
  date: string;
  sections: Array<{
    title: string;
    items: string[];
  }>;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "1.13.2",
    date: "2026-12-31",
    sections: [
      {
        title: "Fixes",
        items: [
          "Rejoining a session keeps your seat after your sign-in changes",
          "Signing out updates live session screens, and location sharing resumes after membership recovers",
          "Bundled body of water places now include ponds and bays, not only lakes and reservoirs",
        ],
      },
    ],
  },
  {
    version: "1.13.1",
    date: "2026-12-15",
    sections: [
      {
        title: "Fixes",
        items: [
          "Matching nearest picks only prefer features inside the play area",
          "Large Measuring all-places unions stay responsive while the disk region computes",
          "Measuring all-places near regions keep overlapping disk lobes and stay continuous near the dateline",
        ],
      },
      {
        title: "Technical",
        items: [
          "Fill Île-de-France bundled POI places (museums, rail stations, parks, and other measuring categories) from Wikidata.",
        ],
      },
    ],
  },
  {
    version: "1.13.0",
    date: "2026-12-14",
    sections: [
      {
        title: "Fixes",
        items: [
          "Measuring, Matching, and Tentacle can place an anchor outside the play area",
          "a cancelled veto or randomize card leaves your hand, a hiding zone catches up after sign-in changes, and join waits for the real map instead of a placeholder",
          "Move pause/resume keeps timer fold order after many intents, empty thermometer lines no longer blank the mask, and a failed truth check shows a soft error without undoing your answer",
          "Measuring questions that cover every place in a dense city use a spread of places so the map does not freeze",
          "Measuring near-regions keep place centers across the date line on dense batches",
          "Measuring category picks keep custom and pack-flavor options instead of jumping to zoo",
          "Measuring places stop searching when the play area is too heavy to load, and ask you to try again or pick another category",
          "Premium sessions preload the same park, museum, and hospital search the map uses",
          "Show Fix Agent replies for string Cursor run results; treat empty FINISHED as failed",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Expand Paris transit recognition across Île-de-France and replace city Paris presets with Île-de-France département and local-area presets (breaking: `bundled:paris*` removed).",
          "Add Paris bundled presets with Métro and RER transit recognition inside the périphérique.",
          "Admin ops desk selection, hierarchy, and empty chat polish",
          "Collapsible readable case brief with copy on incident chat",
          "Matching, Measuring, and Tentacle note when the anchor is outside the play area",
          "Admin incident desk shows why a Cursor launch failed",
          "Incident FixCase unblocks live first, then opens a structured Hotfix PR",
          "Map labels appear and disappear without fading",
          "Cap MapLibre tile cache on constrained devices without enabling full low-power mode",
          "Yield map basemap style toggle off the click path for snappier INP",
          "Measuring all-places soft cap raised to 5000 after scalable disk-union path",
          "Dense Measuring disk unions yield between chunks so the UI stays responsive",
          "Mod intervention console shelf, danger zone, filters, and receipts",
        ],
      },
      {
        title: "Technical",
        items: [
          "Pin Cursor Cloud Agents Hotfix creates to composer-2.5 (fast)",
          "Reconcile orphan FixCase Cursor agents after a failed code_running persist",
          "Retry FixCase support notices through a pendingEffects outbox",
          "Page FixCase poll queries under a shared scheduler budget",
          "Recheck stored Hotfix PR state before FixCase CODE dedupe and on open-PR poll",
          "Hold player location publishes until session membership matches Firestore rules, with one heal retry on deny",
          "Harden FixCase CODE claim, dedupe ownership, and poller handoff retries",
          "Quiet Overpass bad-body and Firestore once-tag noise; meter WebGL map losses; keep Cursor launch upstream detail in the admin-only hotfix thread",
        ],
      },
    ],
  },
  {
    version: "1.12.9",
    date: "2026-12-06",
    sections: [
      {
        title: "Fixes",
        items: [
          "cancel game-area preload Overpass work promptly when the session tears down",
          "recover stuck Firestore listeners, pending question resolve, and hider answer card rewards",
          "cancel category presence Overpass probe when the last preload waiter leaves",
          "Keep map area preload running when leaving the map without ending the session",
        ],
      },
      {
        title: "Improvements",
        items: ["Map tool slots respond before heavy tool UI mounts"],
      },
      {
        title: "Technical",
        items: [
          "Admin Needs-you can enrich PostHog alert summaries, multi-select Suppress/Resolve synced to PostHog, and copy an agent triage prompt.",
          "Upload production PostHog source maps during deploy builds",
        ],
      },
    ],
  },
  {
    version: "1.12.8",
    date: "2026-12-04",
    sections: [
      {
        title: "Fixes",
        items: [
          "Focus the role code field and show the join error next to it after a role-code gate",
        ],
      },
    ],
  },
  {
    version: "1.12.7",
    date: "2026-12-04",
    sections: [
      {
        title: "Fixes",
        items: [
          "Show map Retry when WebGL shader compile fails",
          "Seeker pending-resolve race reads status from the server, not a stale cache",
        ],
      },
      {
        title: "Technical",
        items: [
          "Enrich join_failed with clientVersion, hostVersion, and joinStage",
          "Tag /map location and trail permission-denied once per session; timer failures toast",
          "Matching: station Overpass fetch uses separate rail and bus caps (same as hiding zones) so one tag family cannot fill a single 250 limit",
        ],
      },
    ],
  },
  {
    version: "1.12.6",
    date: "2026-11-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "show unavailable admin division categories with retry when the area probe fails instead of hiding them as empty",
          "Google sign-in in the iPhone home-screen app goes to Google and comes back signed in, instead of sometimes getting stuck on “Opening…”",
        ],
      },
      {
        title: "Technical",
        items: [
          "Tag Firebase permission-denied exceptions and catch map notice dismiss rejections",
          "Matching: Station Name's Length and Station First Letter use the session transit station filter (same set as Transit Line); matching cache bumped to v4 so warm clients do not keep pre-filter Overpass sets",
        ],
      },
    ],
  },
  {
    version: "1.12.5",
    date: "2026-11-07",
    sections: [
      {
        title: "Fixes",
        items: [
          "Measuring send unlocks when place confirmation runs long",
          "Top load progress chip stays centered",
          "Friends and leaderboard sheets stay in the phone column in landscape",
          "Landscape timer chip hides while a tool is open",
          "Zoom controls hide with the tool dock when landscape chrome is collapsed",
          "Transit stops show their real name instead of a stop code, so Station Name's Length and Station First Letter count the station name",
        ],
      },
      {
        title: "Improvements",
        items: ["Support can show a short dismissable notice on the map during a session"],
      },
    ],
  },
  {
    version: "1.12.4",
    date: "2026-11-02",
    sections: [
      {
        title: "Fixes",
        items: [
          'Google sign-in on an iPhone home-screen app no longer stays on "Opening…"; if it can\'t finish, it asks you to try again',
          "Map preload finishes after you switch apps or the session updates, instead of spinning forever",
        ],
      },
    ],
  },
  {
    version: "1.12.3",
    date: "2026-11-02",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map landscape on phones uses the full screen width again",
          "Landscape timer chip no longer covers the tool dock when controls are shown",
        ],
      },
    ],
  },
  {
    version: "1.12.2",
    date: "2026-11-01",
    sections: [
      {
        title: "Fixes",
        items: ["Home-screen and link preview images use the current radar logo"],
      },
      {
        title: "Technical",
        items: [
          "The PostHog error alert webhook no longer deploys a us-central1 copy now that PostHog calls the europe-west1 one.",
          "Session activity pings run only from the map heartbeat and use the server-corrected clock",
        ],
      },
    ],
  },
  {
    version: "1.12.1",
    date: "2026-11-01",
    sections: [
      {
        title: "Fixes",
        items: [
          'Leaving a session that was already deleted now exits it instead of showing "Couldn\'t leave the session"',
          "Measuring to all places in the play area waits for the full place list before Send, so the hider's nearest place is never left out",
          "Tapping the map for your own spot in measure, match and tentacle questions keeps the exact point instead of jumping to a nearby place",
        ],
      },
      {
        title: "Technical",
        items: [
          "The PostHog error alert webhook now runs in europe-west1 next to Firestore and no longer keeps a paid warm instance.",
        ],
      },
    ],
  },
  {
    version: "1.12.0",
    date: "2026-10-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Castle Siege join shows team seats when the session doc is unreadable",
          "Role code appears after the server says it is required",
          "On the map, area caching and Saving progress sit below the status bar and stay centered",
          "Area caching and Saving progress sit at the top instead of covering the map dock",
          "Playing a move card discards only that card, not the whole hand",
          "Admin and landmass matching points stay inside the boundary (including holes)",
          "Bundled Tokyo and Osaka ward play-area sizes no longer ship as negatives",
          "Reverse geocode cache respects the current language",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Add Amsterdam pack with 9 stadsdeel presets, POIs, and flags",
          "Add Land Berlin pack with 12 Bezirk presets, POIs, and flags",
          "Add City of Brisbane LGA pack with 26 ward presets, POIs, and flags",
          "Add Brussels-Capital Region pack with 19 commune presets, POIs, and flags",
          "Add Singapore pack with 55 planning-area presets, POIs, and flags",
          "Pick multiple transit modes for hide, measure, and match stations",
          "Funicular mode and clearer Misc chip on the station filter",
          "Add Utrecht pack with 10 wijk presets, POIs, and flags",
          "Add Wrocław pack with 48 dzielnica presets, POIs, and flags",
        ],
      },
      {
        title: "Technical",
        items: ["Stripe webhooks claim each event before applying entitlements"],
      },
    ],
  },
  {
    version: "1.11.0",
    date: "2026-10-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Ask measuring progress sits under the question instead of covering Send",
          "Confirming coastline no longer looks overdue while waiting for the map server",
          "Dublin coastline measuring drops short inland harbour loops that skewed shade",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Sessions with a transit metro use GTFS stops for hiding zones, Measuring rail stations, and Transit Line matching, with an optional mode filter on create.",
          "Join shows session details and role cards as soon as a valid code resolves, with Join enabled only after you pick a role.",
          "Region packs with empty POI stubs (Sydney and other metros) now ship filled Wikidata places where available.",
          "Map float progress and siege chips use the same frosted chrome as ask HUD",
          "Measuring coastline keeps mid-size inland islands by area so shade can look more accurate",
          "Create Preset picker groups by parent region and searches by name or place",
          "Shorter phones get tighter spacing on Home entry and the seeker map chrome",
          "App updates apply faster after Leave & refresh or Refresh now (reload as soon as the new version takes over; Safari still has a short safety wait)",
        ],
      },
      {
        title: "Technical",
        items: [
          "refactor: Ask map placement progress reads a React store instead of watching the DOM",
          "Create session: combine multiple presets into one play area (union), using the first selected preset for rules.",
        ],
      },
    ],
  },
  {
    version: "1.10.0",
    date: "2026-10-25",
    sections: [
      {
        title: "Improvements",
        items: [
          "Place search shows a progress bar with a time estimate while it looks up matching cities and regions.",
          "Loading a preset and opening the map show how far the boundary download has got.",
          "The map preload indicator now also counts the area boundaries fetched when you create or join a game.",
          "Matching, tentacle and measuring searches show a progress bar with the current step, a time estimate and a Cancel button instead of an endless spinner.",
          "Your own questions no longer wait behind the background map preload, and cancelling a search frees its map-server slot right away.",
          "Joining or creating a game, rebuilding the shaded area, random questions and hider answer checks now show what step they are on.",
          "After you Accept analytics, signed-in accounts may show email, display name, and sign-in provider on the PostHog person profile (with matching privacy disclosure)",
          "Tentacle answers use elim-only map shading without a leftover green disk or edit dot",
          "Hider bottom dock slots are wider so Set zone and Expansion labels fit",
        ],
      },
    ],
  },
  {
    version: "1.9.0",
    date: "2026-10-25",
    sections: [
      {
        title: "Fixes",
        items: [
          "Ask GPS waits for the map blue-dot before timing out when placing a question",
          "Offline resume no longer loops a blank reload; shows a reconnect banner instead",
          "Map recovers from a lost WebGL graphics context with Retry or Reload",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Join by code for Castle Siege sessions: pick Team A, Team B, referee, or observer and enter seat passcodes",
          "NYC presets include local category options for Measuring, Matching, and Tentacle",
          "Player map chrome marks itself resume-ready so PWA resume is less likely to false-fire",
          "Sydney presets include each Greater Sydney LGA as a start option",
          "Oceania continent mark shows in the preset hierarchy",
        ],
      },
    ],
  },
  {
    version: "1.8.0",
    date: "2026-10-25",
    sections: [
      {
        title: "Fixes",
        items: [
          "Wait for session membership before opening live map listeners so mid-join permission storms stop",
          "Only the device that held a seat can reclaim it after its sign-in changes",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Castle Siege Siege phase clocks, travel/geofence guards, capture confirm, and pressure plate chrome",
          "Castle Siege BO1/BO3 series scoreboard, between-games continue, and forfeit chrome",
          "Measuring, Matching, and Tentacle grey categories with nothing in the play area, and Randomize skips them",
          "Sydney specialty pack Matching includes Suburb / Locality (ABS SAL) under LGAs",
          "Dublin presets include local category options for Measuring, Matching, and Tentacle",
        ],
      },
      {
        title: "Technical",
        items: [
          "Tag unexpected Firestore listen and write failures with firestore_op for Error Tracking",
          "Clients keep a per-session heal secret and write its proof on join, create and resume",
          "Joining an open session can only add yourself and change your own role; trail points must match your session role",
        ],
      },
    ],
  },
  {
    version: "1.7.0",
    date: "2026-10-24",
    sections: [
      {
        title: "Improvements",
        items: [
          "Castle Siege Standoff deck, turn clocks, Declare breach oracle, and Skin-S3 standoff chrome",
          "Add a Greater Sydney specialty region pack and bundled preset for city-scale play with LGA matching.",
        ],
      },
      {
        title: "Technical",
        items: [
          "Admin auth uses Firebase custom claim `admin` (no personal emails in git); hands/deck ids move off the member-readable session doc",
          "Load smaller per-state Australia POI bundles for State/Territory presets (national fill remains for whole-country play).",
          "Wire the Sydney specialty preset to a Greater Sydney GTFS stop bundle so station tools prefer pack-backed stops with Overpass fallback.",
        ],
      },
    ],
  },
  {
    version: "1.6.0",
    date: "2026-10-23",
    sections: [
      {
        title: "Fixes",
        items: [
          "omit pack play-area geometryJson on Firestore writes and serve Australia STE/CED by state",
          "Castle Siege create no longer fails when the host is an observer",
        ],
      },
      {
        title: "Improvements",
        items: [
          "feat: Australia location pack with States/Territories and LGA matching",
          "The admin opens on a customisable sessions table that folds into a sidebar when you open a session or incident.",
          "Alert borders follow the alert color instead of always using halt",
          "Castle Siege Fair-split proposal chrome (propose, score, host nudge, lock)",
          "Castle Siege Asks resolve via Functions oracle with confirm-send receipt (classic honor path unchanged)",
          "Withhold measuring auto-answer when the hiding-zone centre is within 50 m of the closer/further flip (point, places, coastline); caution-highlight the truth pin; hider still picks Closer or Further",
          "Caution-highlight the hiding-zone truth pin when it sits within 50 m of a radar elimination edge",
          "Withhold radar auto-answer when the hiding-zone centre is within 50 m of the circle edge; hider still picks Yes or No",
          "Search and share previews use a clearer site name; Premium landing stays fast for crawlers",
          "Withhold thermometer auto-answer when the hiding-zone centre is within 50 m of the hotter/colder flip; caution-highlight the truth pin; hider still picks Hotter or Colder",
        ],
      },
      {
        title: "Technical",
        items: [
          "Admin desk runs on the player theme only; the nested admin theme and Archivo font are gone.",
          "feat: Australia pack CED/SED matching areas and omit oversized pack matching from Firestore session writes",
          "feat: fill Australia pack measuring/matching POIs and sea-level seed from Wikidata and Open-Meteo",
          "PostHog alert webhook responds before the admin email; a Firestore trigger now sends it",
          "Harden prerender SEO checks for JSON-LD and Open Graph site name",
        ],
      },
    ],
  },
  {
    version: "1.5.0",
    date: "2026-10-21",
    sections: [
      {
        title: "Fixes",
        items: [
          "Harden deadline and move integrity (host-only expiry, create forbids moveInProgress, orphan resume ignore)",
          "Tap-map hiding zone keeps the tapped point when offline or when station lookup times out",
          "Search stations no longer spins forever when map data is slow",
        ],
      },
      {
        title: "Improvements",
        items: [
          "feat: Full Southampton location pack with city and ward presets",
          "Castle Siege Pregame setup chrome (arena ledger, seal vault, muster dials)",
          "Dublin offline station catalog covers Dublin Bus, Go-Ahead, Luas, and rail stops for zone Search and tap-snap",
          "Offline station catalogs rebuilt for NYC bus coverage plus refreshed Chicago, London, SF, Portland, and Dublin packs",
          "Nearby stations from a tap lookup are reused for later taps in the same area",
          "Set zone / Search stations use local transit stops first in cities with a transit pack",
          "Hiding-zone and Time Trap station search now merge GTFS stops with Overpass results so thin city bundles no longer hide nearby bus stops",
          "Denser cities keep bus stops in hiding-zone search and map snap when Overpass returns many rail and bus results",
          "Hiding-zone map taps show a center pin that animates to the nearest station when one is found",
          "Home: Friends, Leaderboard, and Stats show after you sign in; Log in and Account open an account page with Premium and sign out",
          "Home shows a compact Update ready callout to leave this device and refresh when a build is waiting",
          "Zone placement hides the dock, supports Back/dismiss on play move, and lets you place on the map after choosing custom",
          "Confirm and Send stay visibly disabled until the action is ready, then show busy feedback while saving",
          "Matching point categories on region packs load bundled places first, same progressive path as Measuring",
        ],
      },
      {
        title: "Technical",
        items: [
          "Castle Siege create entry behind PostHog flag `castle-siege-mode`.",
          "Add one-shot scripts/rebuild-all-gtfs-metros.mjs for multi-metro GTFS rebuilds without Transitland",
        ],
      },
    ],
  },
  {
    version: "1.4.2",
    date: "2026-10-18",
    sections: [
      {
        title: "Fixes",
        items: [
          "Rejoining after your sign-in changed keeps your seat, your role and host status",
          "Tapping the map now moves your Measuring anchor while the target is still loading or after it fails to load",
          "Join waits for the session check and tells players to ask for the role code unless they know they are first on that side",
          "Ending a session for everyone sends one request even on a double tap",
          "Admin Monitor no longer rejoins a session that is already open in the course pane",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin desk on phones has a bottom bar for the start list and Needs you, and incident details use the admin look.",
          "Admin asks for confirmation before dismissing an incident, applying a mitigation, publishing a hotfix or moderating a session.",
          "The admin uses the app's Jet Lag colours and stays dark like the rest of the app.",
          "Tapping the map to place a hiding zone now snaps to the nearest transit station within 200 m, keeps the tapped point when no station is that close, and the map pans smoothly to the chosen station.",
          "Hiders without a hiding zone are asked to set one before answering a question, and the hider map no longer keeps GPS on just because a question is pending.",
          "Admin incidents from PostHog alerts now close on their own once the PostHog issue is resolved, suppressed or archived, and reopen when the issue comes back.",
          "Thermometer GameSize allow-check reuses the session size helper (same as radar).",
        ],
      },
      {
        title: "Technical",
        items: [
          "Session membership heals check a per-member proof, with a no-proof fallback for older sessions",
          "Player-report triage ignores errors from wallet browsers, browser extensions and ResizeObserver warnings, so they no longer launch an automatic hotfix.",
          "Returning-member membership heals run through the join callable with seat and role checks",
          "Emulator tests and CI run the Functions emulator",
          "The PostHog error alert webhook keeps one warm instance, so alerts no longer time out while the function cold starts.",
          "Production bundles no longer inline the whole client env or the App Check debug token",
          "Hiding timer controls send one timer write and one activity event per start",
          "React Doctor config and reasoned suppressions for verified false positives",
          "Track join failures by reason in product analytics",
          'Stale-chunk errors after a deploy ("Importing a module script failed") no longer open admin incidents or launch an automatic hotfix; the app already reloads itself when it hits one.',
        ],
      },
    ],
  },
  {
    version: "1.4.1",
    date: "2026-10-14",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin and hider maps show seekers and hiders together instead of flipping between them, and admin player counts skip locations already gone from the map.",
          'Thermometer distance presets work in metric sessions (no false "already used")',
          'Leaving a session no longer gets stuck on "Couldn\'t leave the session" when the device was already removed from it',
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin course view shows a leg strip of questions asked, a floating runner board, and restyled monitor tabs.",
          "Admin event centre shows a dense start list, the live course, and what needs you side by side, and refreshes every 30 seconds.",
          "Admin event centre gathers incidents and preload requests into one Needs you queue and follows your system light or dark mode.",
          "Admin desk gets a new event centre look with a live status strip.",
        ],
      },
      {
        title: "Technical",
        items: ["Align thermometer GameSize helpers with radar naming"],
      },
    ],
  },
  {
    version: "1.4.0",
    date: "2026-10-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "A map change the server rejects no longer stays on your map or feeds later questions",
          "The pending sync count no longer comes up one short after you change the map offline or clear it during a dropped connection",
          "Tapping the map right after picking a question option no longer gets replaced by your GPS location",
          'Double-tapping Veto or Randomize no longer shows a "Could not play that card" error',
          "Map data no longer fails briefly after rejoining a session",
          "Question countdowns keep ticking while the game is paused",
          "randomize now sends matching and tentacle questions automatically",
          "randomize now sends measuring questions automatically",
          "randomize sends the rolled radar or photo question for the seeker who asked, and tells them when it has to be asked by hand",
          "randomize is refused, and the card kept, when no other question of that tool is left",
          "when randomize cannot send the rolled question, the seeker's tool opens with that option already picked",
          "Send to hiders no longer silently does nothing when you reopen a question tool after sending from it",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map pins can count as a POI (zoo, museum, hospital, and more) for Tentacles, Measuring, and Matching, with a game chat notice when one is added",
          "Setup location pins can be limited to one POI category, which also makes them count in Matching where that category exists",
          "Veto and Randomize sit in their own row under the answers, match the map style, and need a second tap to play",
          "Hiders only see the reply that matches their location (all replies show if it cannot be worked out)",
          "Hiders can add map pins too, including pins that count as a POI for questions, with a game chat notice when one is added",
          "Hiders playing with a physical deck can Veto or Randomize a question from the question card, without turning on the simulated deck",
          "Hiders can tap one of their own map pins to delete it",
        ],
      },
    ],
  },
  {
    version: "1.3.1",
    date: "2026-10-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin incident links open incidents outside the loaded list, with actions",
          "Admin monitor stops re-centering on every player location update",
          "Game timers tick every second again",
          "Map searches recover faster when an Overpass server is rate limiting, and use the Swiss Overpass server for games inside Switzerland",
          "Admin area checks finish quickly during Overpass outages when an area has no divisions at that level, instead of retrying for minutes",
          "Map data errors show quickly during Overpass outages instead of retrying smaller areas for minutes",
          "Thermometer End walk arms again during multiplayer GPS walks once GPS updates",
          "Thermometer map overlay says why Send or Start track is disabled instead of leaving a dead button",
          "Zone corners can go outside the play area; the zone is trimmed to the play area when closed",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin monitor uses a fixed map with a tools column (player roster plus Overview, Log, Chat, Sync, Map and Mod tabs) instead of draggable panels",
          "Admin on phones uses Sessions and Incidents tabs, with incidents opening into a single detail view",
          "Admin session list uses compact rows, toggle filters, and a tighter incident column",
        ],
      },
      {
        title: "Technical",
        items: ["Track thermometer_send_blocked with the block reason"],
      },
    ],
  },
  {
    version: "1.3.0",
    date: "2026-10-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Typing in custom POI and pin fields no longer crashes the app after the second character",
          "Places, nearby, and measuring searches load more often when public Overpass servers are down",
          "Games set up by search, current location, a boundary import, or a saved preset now play inside the area you framed instead of switching to a nearby council or borough (for example Fingal no longer becomes Dublin City)",
          "Pack places and matching areas for those games now come from the council or borough covering the area, or the whole region when it spans several",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Hiders can play Veto and Randomize cards on an open question. The seekers see the card in the game chat.",
          "New How to play guide covering roles, creating and joining a session, game size, hiding, questions, and the end game",
          "New question tool pages for Matching, Measuring, Thermometer, Radar, Tentacles, and Photo, with distances, categories, and how each answer shades the map",
          "New FAQ covering free vs Premium, offline play, supported areas, installing, and location privacy",
          "Home links to How to play, Question tools, and FAQ",
          "Interactive Try it demos on the How to play and question tool pages using the real Ask HUD",
          "Privacy policy discloses Accept-gated masked PostHog session replay (dual with Sentry)",
          "Admin ops desk uses a fixed layout that widens incidents on the incidents route; desk presets and saved layouts are removed and Settings opens from the top bar",
          "Privacy policy: client errors and session replay are PostHog-only after Sentry browser cutover",
          "Privacy policy discloses scrubbed crash reports to Sentry and PostHog (EU), including that an anonymous PostHog ID may sit in local storage before Accept; PostHog session replay remains unused",
        ],
      },
      {
        title: "Technical",
        items: [
          "Privacy policy: third-party processors no longer list Sentry after Functions exceptions move to PostHog.",
        ],
      },
    ],
  },
  {
    version: "1.2.0",
    date: "2026-10-06",
    sections: [
      {
        title: "Fixes",
        items: [
          "International border measuring uses bundled pack geometry on region presets",
          "Collapse duplicate pack and Overpass POIs that share a Wikidata id",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Create silently reuses pack and custom pins/matching when you frame over a saved preset area",
        ],
      },
    ],
  },
  {
    version: "1.1.0",
    date: "2026-10-06",
    sections: [
      {
        title: "Fixes",
        items: [
          "Freehand lines now save to the shared map instead of being rejected by the server",
          "A map change the server rejects now shows an error instead of failing silently",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Bundled location packs for all Swiss cantons",
          "Map sheets slide open consistently (settings, codes, board)",
          "Seekers can retap the map or use My location to move a draft question pin while answering (solo and multiplayer)",
          "Switzerland pack boundaries use proper LV95 to WGS84 (PROJ)",
          "Map Ask sheets finish their close animation before unmounting",
        ],
      },
      {
        title: "Technical",
        items: [
          "Merge multi-placemark KML/KMZ boundaries with one Turf FeatureCollection union",
          "Route landmass obstacle union through the WASM fail-closed kernel",
          "Route measuring isoline unions through WASM and fail closed on buffered-union errors",
          "Add scripts/export-switzerland-boundaries.py for swissBOUNDARIES3D re-export",
          "Measuring progressive polygon unions use the WASM geometry kernel (same family as other kernel ops)",
        ],
      },
    ],
  },
  {
    version: "1.0.5",
    date: "2026-10-05",
    sections: [
      {
        title: "Fixes",
        items: [
          "Session list stays on screen with Retry when a refresh fails",
          "Empty and fail copy on Sessions, Monitor, and the incident queue is short and actionable",
          "Opening the app with no signal no longer shows the content blocker error page",
          "The app reloads to the latest version once you're back online if part of it failed to load offline",
          "The Premium page shows its sign-in options right away instead of waiting on sign-in to load",
          "Privacy policy discloses masked Sentry Session Replay and that error reports may include a pseudonymous account id",
          "Hiding and round timers now stay in sync across phones even when a phone's clock is wrong, and a running timer survives the app being closed or killed.",
          "Solo Measuring and Matching keep map shade when elimination geometry is too large to store, same as multiplayer. Tentacle still saves the Point answer if elim JSON exceeds budget. Map-first Ask tools show send errors in the answer phase instead of failing silently.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin ops desk uses Mantine AppShell and controls with a locked desk viewport",
          "Live sessions is the default filter; extra filters stay behind More filters",
          "Map tiles you've viewed inside the play area stay available offline longer",
          "Chat messages you send without signal now clear from the box right away and go out once you reconnect, without sending twice.",
          "Home, Join and the legal pages load without Google's bot check (reCAPTCHA) until you enter a join code, create a game or sign in",
          'The home page tab and link previews now read "Jet Lag Map Companion · Live Hide + Seek Maps"',
        ],
      },
      {
        title: "Technical",
        items: [
          "Filter OpenFreeMap tile and Cloudflare KV miss spans from Sentry noise",
          "Harden Sentry SDK 11 privacy defaults, Overpass span filtering, and the first-party envelope tunnel",
          "Sync Firebase account id into Sentry and instrument React Router navigations",
          "Unknown web addresses now answer with a real 404 (the app's not-found screen still shows), and search engines can see the noindex on shared join links",
        ],
      },
    ],
  },
  {
    version: "1.0.4",
    date: "2026-10-04",
    sections: [
      {
        title: "Fixes",
        items: [
          "Coastline near-region shade fails closed when WASM is unavailable (no TypeScript distance-threshold fallback)",
          "The game reconnects on its own after your phone wakes up or the signal comes back, instead of staying stuck on old data",
          'End Game, found hider, time traps and card plays apply right away on a weak or lost signal instead of hanging or showing a false "check your connection" alert; they sync when you reconnect',
          "Hider map blue-dot reuses the truth GPS watch instead of starting a second one",
          "Losing signal while a screen is loading no longer reloads the app into a blank page; it waits for the connection to come back and then refreshes",
          "The hider's answer timer now starts when your question reaches them, not when you tapped Ask without signal",
          "Answering or cancelling on a patchy connection no longer leaves a question stuck half-done",
          "Coastline and border measures recover when Overpass times out on a large custom play area",
          "Matching and measuring place lists recover when Overpass times out on a large custom play area",
          "Tentacle places recover when Overpass times out on a large search radius",
          "Bottom sheets reopen fully after a grabber drag-to-dismiss",
          "Hide optional app-update notices during a live session, including Home Continue",
          "Do not auto-apply optional updates until the session is cleared",
        ],
      },
      {
        title: "Improvements",
        items: [
          "When the connection looks fine but your moves aren't going through, the app notices quickly and shows you're offline",
          "Create sheet uses iOS Settings-style grouped rows on Where, Rules, and Play",
          "Create page groups Where, Rules, and Play, and tucks rare tools under More tools",
          "Confirm button now says Create game",
          "Create flow uses Where, Rules, and Play steps",
          "Measuring coastline and linear near-region shade follows the distance band instead of a coarse cell grid.",
          "Questions you ask without signal are saved on your phone and send as soon as signal returns",
          "Privacy policy notes server-side Premium purchase analytics to PostHog after Stripe payment",
          "Screen-to-screen moves use smoother page transitions when motion is allowed",
        ],
      },
      {
        title: "Technical",
        items: [
          "Lighthouse CI audits the same prerendered HTML prod serves for every route, with ratcheted score floors",
          "Restore route-named Sentry pageloads with LCP/CLS after the SDK 11 span-streaming default",
          "Forward Sentry tunnel envelopes byte-exact so Session Replay uploads stop failing with 400",
        ],
      },
    ],
  },
  {
    version: "1.0.3",
    date: "2026-10-04",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map data loads more reliably after Overpass timeouts and shared cache misses",
          "Freehand map strokes disable pan through the native MapLibre map",
        ],
      },
      {
        title: "Technical",
        items: [
          "Restore Overpass R2 L2 via aws-sdk and raise proxy client timeout above Postpass",
          'Drop leftover React Compiler "use memo" directives under full compile',
          "Continue stale-session purge after a single delete failure",
          "Drop expected session-ops agent-limit and IndexedDB createOrUpgrade abort noise from Sentry",
        ],
      },
    ],
  },
  {
    version: "1.0.2",
    date: "2026-10-03",
    sections: [
      {
        title: "Fixes",
        items: [
          "Ask tool sheets slide open like Settings instead of popping in",
          "Coastline measuring shade uses true distance to the coast (no inflated buffer bands)",
          "Hider truth tips use the hiding-zone center until end game, with coastline ties counting as Closer",
          "Landmass answers still paint elimination shade when the region is too large to store",
          "Play Move works without signal — the timer pauses from when you played the card and syncs when you reconnect",
          "Thermometer map errors show on the map chrome when the sheet is hidden",
          "Region data, transit, and elevation requests now time out after 15 seconds each on a bad connection instead of hanging",
          "A slow connection now shows a connection message instead of blaming GPS",
          "Opening chat or the session log no longer jumps the screen",
          "Clear deleted Stripe customer ids from Firestore and reuse live customers by firebaseUid before create",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Pins and zones save faster on a weak signal by skipping a redundant membership check",
          "Map status notices sit under the status rail instead of over the tool dock",
          "Update waiting auto-dismisses after a few seconds",
          "Question map shading keeps working offline after you've opened the app online once",
          "Transit data you have loaded once stays available offline",
          "The join screen shows up right away on first visit instead of after the app finishes loading.",
          'Chat messages and questions show "Waiting to send" until the game confirms them, the sync chip says "Last known state" instead of "Synced" when you\'re looking at cached data, and rejected actions now tell you they didn\'t sync',
        ],
      },
      {
        title: "Technical",
        items: [
          "perf: Elimination shade unions new annotations onto the prior mask when only adding",
          "Enable React Compiler full compile mode",
          "Drop redundant overlay-open useCallback wrappers under React Compiler",
          "Drop redundant waitingOnHost useMemo under React Compiler",
          'Session actions that need signal (join, leave, end, role codes, rematch) now say "Needs a connection" right away instead of hanging, and retry safe ones automatically on a flaky network.',
        ],
      },
    ],
  },
  {
    version: "1.0.1",
    date: "2026-10-02",
    sections: [
      {
        title: "Fixes",
        items: [
          "Ask tools use your map location when GPS one-shots fail",
          "Players keep their seat in the game after losing signal instead of rejoining as someone new",
          "Coastline measuring waits for the distance to finish before Send unlocks",
          "Home and info pages load faster.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Create screen opens faster; tap the map to start framing your area.",
          "The home screen shows up right away instead of a brief “Starting…” splash",
        ],
      },
      {
        title: "Technical",
        items: [
          "Replace CVA button with Mantine Button and drop unused class-variance-authority / @radix-ui/react-slot.",
          "Annotate hot map and session parents for React Compiler coverage",
        ],
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-09-30",
    sections: [
      {
        title: "Improvements",
        items: [
          "Mantine/iOS is the player UI (program close)",
          "Survey dual path removed after the Mantine migration",
        ],
      },
      {
        title: "Technical",
        items: ["Wave 7 dead-code purge (routes, components, fixtures, deps, package.json policy)"],
      },
    ],
  },
  {
    version: "0.17.1",
    date: "2026-09-28",
    sections: [
      {
        title: "Technical",
        items: [
          "Heal deleted Stripe customers before Checkout and billing portal.",
          "Restore tentacle Send gate until a POI is confirmed.",
        ],
      },
    ],
  },
  {
    version: "0.17.0",
    date: "2026-09-28",
    sections: [
      {
        title: "Fixes",
        items: [
          "Creating a session no longer fails with a one-off permissions error while auth is still settling",
          "Game-over results show hide/seek phase times for local, sparse, and legacy docs",
          "Sync status chip text tracks connection tone again",
          "User-location and transit map icons resolve when the pin paints before sprites finish registering",
          "Pack map boot no longer floods Open-Meteo elevation when a dense sea-level seed is present",
          "Chat keyboard inset no longer stacks on top of sheet safe-area padding",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Scenario kit and `/dev/scenarios` for local/emulator fixture worlds",
          "Playwright e2e bands 4–F and related fixtures land with Wave 6",
          "W1-P player UX work that lived only on Wave 6 reaches main",
          "Home version chip uses denser Mantine sizing with a 24px hit floor",
          "Game-over, leaderboard board, and host-confirm sheets use SheetHost drawers",
          "Map banners and chips use the shared Mantine float surface (tones, touch targets, narrow layout)",
          "Home tagline sits under the title; version opens changelog from a pill under the logo",
          "Player phone column max width raised to 440 for Pro Max-class screens",
          "Premium uses the shared sticky entry header and Back link like Friends and Stats",
          "Premium checkout catalog, packs, and unlimited CTAs restored after the Wave 6 absorb regression",
          "Home shows the brand mark beside the title and opens What’s new from the version chip",
          "Create-session framing map hides zoom, compass, and sat/map chrome",
          "Bottom sheets use a larger drag handle, edge padding, and fill to the phone bottom",
        ],
      },
      {
        title: "Technical",
        items: [
          "EntryAsyncButton busy feedback for async entry CTAs.",
          "Remove AnimatedOverlay and MotionSheet; ban reintroduction in vitest",
          "Phone-shell e2e letterbox and fill smokes cover the 440 host",
          "Refresh player README with screenshots and contributing guide.",
          "Route page-transition reveal gates covered by unit tests",
        ],
      },
    ],
  },
  {
    version: "0.16.0",
    date: "2026-09-27",
    sections: [
      {
        title: "Fixes",
        items: [
          "Persist location Allow so Safari map reloads skip the banner when Permissions stays masked as prompt",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Hider set/move zone uses map-first placement (method chips, then map overlay)",
          "Hide Undo/Redo on the hider tool dock in multiplayer sessions",
          "Player UI runs in a fixed phone-width shell; desktop ops layout removed",
          "Map chrome, drawers, and entry routes stay inside the phone column",
          "Session support agent shows a working state while Cursor Cloud Agents finishes the reply",
          "Player bottom sheets support drag-to-dismiss with iOS-style open/close motion",
        ],
      },
      {
        title: "Technical",
        items: [
          "Run session-ops turns on Cursor agents with HTTP MCP instead of OpenAI chat-completions",
          "Gate CI on zero ESLint warnings and clear existing lint debt",
          "Geometry kernel production path is WASM-only (G0–G5j); client override and TypeScript dual-path removed for shipped ops",
        ],
      },
    ],
  },
  {
    version: "0.15.0",
    date: "2026-09-27",
    sections: [
      {
        title: "Fixes",
        items: ["iPhone standalone PWA map paints full-bleed under notch and home indicator"],
      },
      {
        title: "Improvements",
        items: [
          "Mantine Wave 5: player chrome CSS prune and error surfaces on Mantine.",
          "Smoother placement map camera reframes (ease/fly from shared motion tokens)",
          "Softer elimination shade opacity transitions under reduced-motion rules",
          "Drop the redundant map tools HUD coach toast; first-run Map tools guide remains",
        ],
      },
    ],
  },
  {
    version: "0.14.0",
    date: "2026-09-27",
    sections: [
      {
        title: "Fixes",
        items: [
          "Measuring: closer/further answers keep map shade after confirm in multiplayer, even when the region is too large to store as a polygon",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Land Mantine player UI through Wave 4 (entry chrome, tool hosts, map islands).",
          "Tentacles: recommended answers use the hiding-zone center unless the seeker is actually inside the zone",
          "Map chrome: full-bleed hunt tool deck with even tool spacing and shared safe-area overlay padding.",
        ],
      },
    ],
  },
  {
    version: "0.13.0",
    date: "2026-08-16",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: prevent marker-icon errors while map styles load or change",
          "Session: prevent errors when a photo question has already finished",
          "Measuring: large place lists and detailed borders still shade the map instead of stopping with a complexity error",
          "Tentacle: long place lists still shade; saving may fail if the mask is too large to store",
        ],
      },
      {
        title: "Improvements",
        items: [
          "iOS Mantine is now the default player look on web and PWA. The old dual path and PostHog player-ux world flag are gone; stale jl.playerUi.mantine localStorage is ignored.",
          "Live map: clearer status strip and stake-plate tool islands outdoors (plain labels, sync text with icon, simpler landscape controls)",
          "Live map: question ask HUD and map sheets use the iOS Mantine player look (plain labels, stake-plate sheets)",
          "Home and secondary screens use the iOS Mantine player look, with a shared empty state for lists and recovery copy",
          'Measuring: shows a quick outline of the shaded area, then adds detail, and no longer blocks with "too complex" on preview',
          "Matching: every island and admin area in the play area can be used, not a hidden 50-area cut",
          "Tentacle locations: keep the place list within the map rail so previews stay visible, and tap a confirmed place on the map to select it",
        ],
      },
    ],
  },
  {
    version: "0.12.0",
    date: "2026-08-16",
    sections: [
      {
        title: "Fixes",
        items: [
          "Sheets restore focus on close; join code fields use labeled inputs.",
          "Firebase App Check uses reCAPTCHA Enterprise so session join and live play work again on production.",
          "Ops board-economy toggle: enable works on large map areas; the control locks and explains when the hide timer has already started.",
          "Session: block outdated clients below the global minimum app version until they refresh",
          "Found hider: declaring the hider found and confirming or declining that request no longer fail with a permissions error; failed writes show an alert instead of crashing silently.",
          "End game: hiders (including the host when playing as hider) no longer see End end game; that cancel control stays for non-hider hosts only.",
          "Pending questions on the hider map show recommended elimination shading while waiting for sync. Seeker and hider maps keep pending overlays visible during Firebase writes instead of a blank gap.",
          "Map: overlays and shading stay aligned while pinching and panning",
          "Map: transit and live-location icons no longer fail to register when the basemap reloads mid-load",
          "Map: restore game-area and question shading on MapLibre (layers bind to GeoJSON sources again)",
          "Map: fix touch/mouse pan stalling after a short nudge (camera stop no longer kills the active drag)",
          "Map: fix choppy pan and broken two-finger pinch zoom after MapLibre cutover",
          "Measuring: large multi-place questions (e.g. many parks) use a lighter disk union so phones are less likely to run out of memory",
          "Measuring: dense admin-border distance previews (for example Dublin LEAs) no longer crash the map on Further / step 3",
          "Measuring: over-dense place lists or border data are blocked with a clear message instead of freezing the map",
          "Session: if an answered question cannot be drawn, it cancels instead of crashing the map on every reload",
          "Measuring: overly complex shade regions are simplified when possible, or blocked with a clear message so the map does not freeze",
          "Map: keep location tools working when public Overpass is busy (extra mirrors + Postpass fallback).",
          "Session: queued annotation writes flush when you return to the app after backgrounding or a bfcache restore",
          "Map: restore smooth camera moves when opening question tools and updating placement drafts",
          "Matching: only places inside the play area count (no nearby expanded search)",
          "Radar: yes/no answers shade the eliminated side of the circle correctly (yes keeps the disk clear; no shades it)",
          "Game over rematch: switch roles keeps role codes working and shows a clear error if rematch is blocked",
          "Radar: answering Yes means within range (inside the circle for elimination).",
          "Map: overlays no longer crash the map when a layer’s source id changes mid-session",
          "Map chrome: raise the phone Session side stack so it no longer overlaps Zoom / Recenter",
          "Live map: seeker and hider pins fade as GPS goes quiet, show last-seen on the tooltip, and disappear after 60 minutes without an update",
          "Session exit: your live location pin is removed for other players when you leave or return home after game over",
          "Tentacle: answering a dense place list (e.g. many hospitals) no longer crashes the seeker map; failed draws cancel instead of retrying forever",
          "Tentacle: very large place lists are refused before heavy shading work so phones stay responsive",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Ask: question tools and hider zone use map HUD chrome (cue, chips/catalog, send strip) instead of floating wizard panels",
          "Map chrome: Session tools stack on the right above zoom; Hunt question tools stay visible without horizontal scroll.",
          "Map: MapLibre is now the only map engine; Leaflet has been removed",
          "Map: internal MapLibre rendering engine (not player-selectable yet) with OpenFreeMap vector streets",
          "Session: role-code stamps with tap-to-reveal and copy from the Session island Codes sheet and Settings",
          "Join: request access when a side is gated; leaders accept or decline from the map alert",
          "Joining a side now requires a role code when that team already has players, or for observers. Hosts and team leaders can copy or regenerate codes from session settings.",
          "Board economy (ops admin): optional hider deck simulation - hand limit 6, sequential question rewards, power-ups, time bonuses, and curse clears. Off by default; only the ops admin account can enable it per session.",
          "Session settings: invite friends with a shareable join link. Opening the link prefills the session code on Join.",
          "Tools: question wizards use a shared Place → Configure → Ask flow with a phase rail and clearer commit actions",
          "Tools: thermometer Place requires enough pin-to-pin travel before Continue; Manual pins peek the sheet so map taps land",
          "Tools: wizard sheet peeks during Place and dims the map chrome so placement stays obvious",
          "Board hand: host can enable simulate-deck in Advanced rules (not ops-only). Hand sits next to Set zone; Move appears only with a Move card; answering shows a keep/discard draw pick.",
          "Found: seekers can still request Found while End Game is active.",
          "Found station: seekers start End Game immediately (no hider accept). In-zone questions answer from the hiding place; End Game banner stays alert-only.",
          "Hider map: keep Set zone / Expansion centered in the bottom dock; move Recenter onto the left stack with zoom and satellite",
          "Hiders can answer the open question from a map banner without opening chat. The chat badge for that question clears when they answer there.",
          "Hider Hunt: content-sized centered island so Set zone and Expansion labels stay readable",
          "Location: ask in-app why GPS is needed before the browser prompt, and show a clear blocked state with Try again instead of silent map-entry requests",
          "Map chrome: replace the dual-row tool dock with floating History, Hunt, Session, and Map-controls islands (Log + Recenter; Found/End only when eligible; More menu retired)",
          "Map: left-stack compass replaces Recenter; tap resets view and orientation; two-finger rotate",
          "Map: compact on-map attribution with OpenStreetMap copyright link",
          "Map: satellite view shows place and boundary labels over imagery",
          "Map: street basemap uses OpenFreeMap only; style toggle uses local preview thumbnails",
          "Privacy: name OpenFreeMap instead of CARTO for street map tiles",
          "Map: two-finger tilt is available for interactive maps when low-power mode is off (starts flat); low-power mode keeps the map flat",
          "Street map: measuring, tentacles, and matching place tools show map place previews right away, then confirm before you can send; tap near a labeled place to snap to it. Satellite keeps search only (no map place hints).",
          "Matching: recommended-preset place lists load from bundled data right away; live map data may still refresh quietly in the background.",
          "Presets: optional location pack attaches when your play area overlaps a supported city, with a quiet chip to clear or change and a request option when none match.",
          "Measuring: pack coastline and sea-level seeds load before Overpass/elevation enrich on region-pack presets",
          "Presets: more place types (zoos, libraries, and similar) load from recommended region packs when bundled data is available",
          "Pan hides left map controls and bottom/right chrome islands for seekers and hiders.",
          "Map: keep question tools open while panning during placement so thermometer A→B and other map taps still work",
          "Play Move: seekers see PHASE MOVE, the session timer pauses for everyone (including non-host hiders), and station search waits until you tap Search stations in this area",
          "Recommended presets: place lists for measuring and tentacles load from bundled data right away; live map data may still refresh quietly in the background.",
          "Custom presets: request a manual location preload review from the preset editor (not instant).",
          "Recommended presets: Expansion Pack starts off; hosts can still turn it on in session settings",
          "Question answers: clarify that recommended truth uses each hider's hiding-zone center until end game, then a frozen end-game GPS snapshot. Hider map shows an answer-reference pin at that point. End-game accept is blocked when any confirmed hider lacks a recent location.",
          "Game over rematch starts a fresh round: roles swap once, the map and live pins clear, and the hiding timer waits for the host",
          "Home: remove the tutorial page and Home guide entry",
          "Map: drop the first-run sheet link to the full tutorial",
          "Map: reopen map tools guide from Settings → Session",
          "Map: first-run map tools sheet dismisses with Got it",
          "App: redirect old /tutorial links to Home",
          "Role codes load faster when you open Codes and tap Reveal - the app warms the request in the background and the server fetches session data in parallel.",
          "Metric sessions: hiding zones 500 m (small/medium) or 1 km (large); radar maxima 10 / 40 / 160 km by size; thermometer 1/5, 1/5/15, or 1/5/15/75 km; game-size thresholds 250 / 2,500 km²",
          "Coastline measuring rule uses a 2 km waterway width; photo clearance and section sizes follow the session distance edition",
          "Measuring catalog defaults to the 20 book options; admin3/admin4 borders and custom place unlock with the custom question pack",
          "Question reuse: costs show as sequential draws (D3P1 ×2), not combined totals (D6P2).",
          "Sea level measuring: denser preset elevation seeds and local freehand refine so truthful closer/further answers keep the hider possible.",
          "Seeker dock: Undo and Redo bookend the Hunt tools, with equal-size question and Draw chips spanning the middle",
          "Seeker dock: Undo and Redo sit with equal-size question tools in the bottom-middle Hunt island; Draw moves to the right Session dock",
          "Map: show zoom for hiders and stack zoom above the satellite toggle on the left for everyone",
        ],
      },
      {
        title: "Technical",
        items: [
          "Measuring near-regions (coastlines and multi-place disks) run on the WASM geometry kernel by default, with TypeScript fallback.",
          "Spatial Voronoi runs on WASM by default (TS d3-delaunay fallback on failure)",
        ],
      },
    ],
  },
  {
    version: "0.11.0",
    date: "2026-08-02",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin ops desk is less likely to false-reload after returning to the tab",
          "iPhone PWA: tool dock sits flush through the home indicator with no navy gap below tools",
          "Map: stop downloading huge landmass data in the background when you open the map. Large Overpass responses are blocked at the server (fixes random freezes and tab crashes on mobile Safari)",
          "Map: measuring distance previews (including local electoral area borders) no longer freeze the map",
          "Map opens without getting stuck on Loading game boundaries for many seconds",
          "Map status rail: Start and sync controls keep ≥44px touch targets without growing the bar",
          "Session: if the host’s account drifts, the session transfers host control to another player so the timer stays controllable",
        ],
      },
      {
        title: "Improvements",
        items: [
          "PWA: home-screen icons use PNG for sharper installs on iPhone and Android",
          "PWA: in-app tip guides Add to Home Screen on iOS and install on Android Chrome",
          "Map: compact on-map attribution with OpenStreetMap copyright link",
          "Map: satellite view shows place and boundary labels over imagery",
          "Map: street basemap uses OpenFreeMap only; style toggle uses local preview thumbnails",
          "Admin ops desk: Monitor map, roster, and rail panels are draggable and resizable inside each saved desk preset on wide layouts",
          "Admin ops desk: drop stock Session watch / Incident triage / Ops overview presets; cold-start Scratch and keep only user-named layouts",
          "Map landscape: collapse status rail and tool dock by default on phone/tablet landscape, with a mini timer chip (and sync text when unhealthy) to reveal full chrome on demand",
          "Create session: role, size, tier, and unit changes feel more responsive on mobile",
          "Map: when a session is gone, dim the map chrome, disable tools and timer, and show Retry plus Return to join",
          "Map tool dock keeps short text labels under each icon on compact phone widths instead of icon-only slots",
          "Map sync indicator shows plain Offline or Sync issue text when connection is unhealthy",
          "Map status rail: ticker-band layout gives the timer column more room and compresses operation and phase fields",
          "Map: play-area and admin boundary strokes scale with zoom so borders stay readable from country to street level",
          "Privacy: name Nominatim, Esri, Open-Meteo, USGS, Transitland/TfL/CTA, Cloudflare, and Resend among third parties",
          "Privacy: name OpenFreeMap instead of CARTO for street map tiles",
          "Map settings: show Esri attribution when satellite basemap is selected",
          "End-game disk elimination masks use the WASM geometry kernel when available (override with `jl.geometry.maskKernel=ts`)",
          "Tentacle elimination shading now uses the Rust geometry kernel by default (override with `jl.geometry.maskKernel=ts`)",
        ],
      },
      {
        title: "Technical",
        items: [
          "Disk WASM measured ≤1.0× TS on overlapping and ten-disk fixtures with topology parity (2026-07-29)",
          "Spatial Voronoi WASM kernel + async caller wiring (ready flag stays off until the ≤1.1× perf gate)",
        ],
      },
    ],
  },
  {
    version: "0.10.8",
    date: "2026-07-27",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: status rail keeps fixed height with stacked dual timers and aligned columns so header fields no longer overlap",
        ],
      },
    ],
  },
  {
    version: "0.10.7",
    date: "2026-07-27",
    sections: [
      {
        title: "Improvements",
        items: [
          "Map: home control sits in the status-bar brand cell, and dual timers share one row so the header no longer grows",
        ],
      },
    ],
  },
  {
    version: "0.10.6",
    date: "2026-07-27",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin ops desk: dragging a preset chip onto another lands on that chip instead of one slot past it",
          "Admin ops desk: leaving /admin uses only the top-bar Home control, and the duplicate Back header above the desk no longer shows",
        ],
      },
    ],
  },
  {
    version: "0.10.5",
    date: "2026-07-27",
    sections: [
      {
        title: "Fixes",
        items: [
          "Metro games (Dublin and others): stop downloading huge hidden admin border data in the background, fixing a Safari crash when measuring a local electoral area border",
        ],
      },
    ],
  },
  {
    version: "0.10.4",
    date: "2026-07-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Questions: seekers can dismiss an expired open question so the game is not stuck waiting forever",
          "Photo: Mark sent and cannot-answer show the right text in the session log",
          "Home: keep the public URL on `/` when serving the prerendered marketing page, and stop leaking `/prerender/home/` in the address bar",
          "Returning to the app after switching away no longer shows a blank screen; rejoining an active session no longer sticks on Verifying",
          "Map: tentacle and matching elimination shading keeps the answered site clear when POIs are clustered",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin ops desk: preset chips take less space, and you can drag to reorder, choose a default, and manage presets from one list",
          "Admin ops desk: restore a Home control in the top bar to leave /admin",
          "Admin ops desk: always show both spectator map layers, polish panel resize/drag, resolve/dismiss incidents from the queue, and hide admin prompts from player incident chat",
          "Admin ops desk: denser grid, no horizontal scroll, hover resize handles, place-from-empty, and preset default/reorder/edit",
          "Map: add Light and Dark street basemap themes (Light default), keep Map↔Satellite toggle, and soften satellite tiles under the HUD",
          "Map: restyle the session status bar to labeled OPERATION / PHASE / TIME LEFT columns with dual timers, and move home/sync below the bar so values stay readable on narrow phones",
          "Navigation: open the next screen right away instead of covering the app with a loading overlay, and show settle progress in-shell",
          "HUD panels and sheets: restrained theme-matched scrollbars on desktop and admin chrome",
        ],
      },
    ],
  },
  {
    version: "0.10.3",
    date: "2026-07-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Safari: when a content blocker stops App Check, show a clear error page with steps to allow this site and a Try again button",
          "Premium: Google sign-in opens a popup again on Chrome instead of a full-page refresh that leaves you signed out. If a fallback redirect still fails, show a clear allow-popups message instead of staying signed out silently",
        ],
      },
    ],
  },
  {
    version: "0.10.2",
    date: "2026-07-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Prevented repeated reloads when a server-requested app refresh stays active after you reload",
          "Session leave: still leave locally when host role already moved or the session already ended",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Error screens: branded 404 page and shared crash shell instead of a silent home redirect",
        ],
      },
    ],
  },
  {
    version: "0.10.1",
    date: "2026-07-26",
    sections: [
      {
        title: "Fixes",
        items: [
          "Found Hider: remote found/confirm/reset fields sync to every device again",
          "Thermometer: max walk duration still fires while GPS keeps updating",
          "Play Move: timer resumes if relocating fails after pause",
          "Join and continue: refresh auth before joining and retry once on permission errors, with clearer error copy when the server still rejects",
          "Map: throttle viewport updates while panning and keep transit icons/polylines stable so the map stays interactive with transit on",
        ],
      },
    ],
  },
  {
    version: "0.10.0",
    date: "2026-07-26",
    sections: [
      {
        title: "Fixes",
        items: [
          'Matching: Landmass (and admin-division) questions no longer collapse the whole play area into one "Mainland" because of a broken Overpass query. Landmass splits still use river/canal/dock waterways (not stream/ditch) to keep Overpass payloads tractable.',
          "Safari blank/broken load after the geometry WASM cutover: allow `wasm-unsafe-eval` in CSP (WebKit requires it; Chrome often did not) and stop shipping the main bundle as undownleveled `esnext`.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Report a problem from the map or home: live incident chat with the admin, ops mitigations, and hotfix forced-refresh with a short grace countdown. Admin desk at /admin/incidents.",
          "Ask a fix agent after reporting a problem: natural-language help, session-only tools, and a waiting-on-host banner when the host must approve a change.",
          "Host confirmation sheet and push alert when a fix agent needs your OK for a destructive session change.",
          "Session log: chronological activity timeline (session/timer phases, question lifecycle including thermometer walk, answers). Filters removed; newest events stay on top.",
        ],
      },
      {
        title: "Technical",
        items: [
          "Map: elimination masks use the WASM geometry kernel by default; set `jl.geometry.maskKernel=ts` (or the env override) to force TypeScript.",
          "Enable the WASM geometry kernel for radar/half-plane shading (still overridable via `jl.geometry.maskKernel` / env). Measuring geodesic buffers stay on TypeScript until their ready flip.",
        ],
      },
    ],
  },
  {
    version: "0.9.5",
    date: "2026-07-25",
    sections: [
      {
        title: "Fixes",
        items: [
          "Measuring: near-region shading uses a finer circle so closer/further masks match the real distance again",
          "Questions: answering a radar or thermometer once can no longer leave two shaded rings on the map",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Privacy: PostHog analytics may use local storage after Accept; page leaves and Core Web Vitals included; a signed-in account may be linked to the analytics ID",
        ],
      },
    ],
  },
  {
    version: "0.9.4",
    date: "2026-07-25",
    sections: [
      {
        title: "Fixes",
        items: [
          "Timer: answer deadline expiry always pauses the hiding timer for everyone, even if the host device was out of sync",
          "Thermometer: abandoned GPS walks auto-cancel on the host after they go stale so the game is not stuck on walking",
          "App: page pinch zoom is locked again on mobile; map zoom unchanged",
        ],
      },
      {
        title: "Improvements",
        items: [
          "SEO: marketing pages ship share previews and crawlable titles; app routes stay out of search results",
        ],
      },
    ],
  },
  {
    version: "0.9.3",
    date: "2026-07-25",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: top status bar clears the iPhone PWA notch again (safe-area padding was dropped from CSS)",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Privacy: replace Google Analytics with anonymous PostHog EU product analytics (no analytics cookies)",
          "Privacy: ask before loading optional PostHog product analytics, with Accept or Decline",
          "Accessibility: pinch zoom is allowed again on mobile viewports",
          "Accessibility: action and dim text colors meet stronger contrast on dark surfaces",
          "Create session: Use my location requests GPS only when you tap the button",
        ],
      },
    ],
  },
  {
    version: "0.9.2",
    date: "2026-07-24",
    sections: [
      {
        title: "Improvements",
        items: [
          "Sessions: host Leave transfers host to another player, or ends the session when you are alone",
          "Sessions: End session uses the server end path so join codes are freed",
        ],
      },
    ],
  },
  {
    version: "0.9.1",
    date: "2026-07-19",
    sections: [
      {
        title: "Improvements",
        items: [
          "Join code preview feels snappier (debounced lookup + short cache). Premium status survives a brief reload from the last good snapshot",
          "Offline annotation sync is honored when the browser wakes the app via Background Sync (interval flush still covers other cases)",
        ],
      },
    ],
  },
  {
    version: "0.9.0",
    date: "2026-07-19",
    sections: [
      {
        title: "Fixes",
        items: [
          "Observer map: admin observe frames the session play area instead of 0,0 on first monitor join",
          "Thermometer: cancel GPS walks when the seeker leaves or is no longer in the session",
          "Thermometer: hosts and walk creators can cancel a stuck walk from the timer",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Desktop entry and social: wide screens constrain home, join, premium, auth, feedback, tutorial, presets, stats, and leaderboard columns; Friends uses a list plus detail split",
          "Desktop map: ops-desk shell with a left tool rail and expanded status bar; bottom dock hidden at 1024px and up",
          "Desktop map panels: settings, chat, and session log open in a right contextual rail instead of bottom sheets; digit keys select question tools on fine pointer",
          "Leaderboard: compact board filters, lead pack for top ranks, and sticky self rank when you scroll away",
        ],
      },
    ],
  },
  {
    version: "0.8.2",
    date: "2026-07-19",
    sections: [
      {
        title: "Fixes",
        items: [
          "Leaderboard metric filters: scroll within the chip strip without sideways page scroll.",
        ],
      },
    ],
  },
  {
    version: "0.8.1",
    date: "2026-07-17",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: exporting a session map no longer fails when the page uses modern color styles; you get a short alert if export still cannot finish",
          "Reliability: fewer noisy crash reports from Safari network blips and temporary sign-in storage hiccups",
        ],
      },
    ],
  },
  {
    version: "0.8.0",
    date: "2026-07-16",
    sections: [
      {
        title: "Fixes",
        items: [
          "Navigation: fix missing page transitions on Safari and the installed PWA when moving between screens like Home and Create",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Accounts: choose a unique username after sign-in; Friends, Leaderboard, and Stats prompt if you have not set one yet",
          "Friends list: search usernames and manage incoming and outgoing friend requests from the Friends page",
          "Leaderboard: ranked list with loading skeletons, empty state, and highlight for your row",
          "Map: smoother camera moves when placing questions, with no more zoom jump on radius or answer changes and no fighting the animation if you pan mid-move",
        ],
      },
    ],
  },
  {
    version: "0.7.2",
    date: "2026-07-15",
    sections: [
      {
        title: "Fixes",
        items: [
          "Premium: Google sign-in works again under enforced content security policy, using a popup on mobile with a full-page redirect fallback only when the popup is blocked.",
        ],
      },
    ],
  },
  {
    version: "0.7.1",
    date: "2026-07-14",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: harden elimination-mask worker failures and radar submit errors so map rejoin no longer white-screens on stale worker crashes or bad polygon data",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map: use smarter per-tool camera framing during question placement, fit post-answer shades, and add a Recenter button while placing questions",
        ],
      },
    ],
  },
  {
    version: "0.7.0",
    date: "2026-07-14",
    sections: [
      {
        title: "Improvements",
        items: [
          'Game over: seekers can declare "Found hider" with hider confirmation; post-game sheet shows stats, map replay stub, and same-session rematch with role swap',
          "Stats & social: personal stats dashboard, friends list, and opt-in leaderboards from new Home header icons and Play hub",
          "Home: Create, Join, and Custom game actions move into a Play hub sheet",
        ],
      },
    ],
  },
  {
    version: "0.6.3",
    date: "2026-07-14",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin: Google and Apple sign-in use redirect flow (more reliable under strict CSP)",
          "Sign-in: CSP violations on admin and premium pages resolved",
          "Admin monitor: map annotations now live-refresh when players place tools",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Photo answers: when in-app upload is unavailable, hiders can send the photo in your group chat and mark it sent in game chat",
        ],
      },
    ],
  },
  {
    version: "0.6.2",
    date: "2026-07-14",
    sections: [
      {
        title: "Fixes",
        items: ["Map: remove tilted view setting and HUD control."],
      },
    ],
  },
  {
    version: "0.6.1",
    date: "2026-07-14",
    sections: [
      {
        title: "Improvements",
        items: [
          "Map settings: optional tilted map view with a settings toggle and HUD control; low-power mode keeps the map flat.",
        ],
      },
    ],
  },
  {
    version: "0.6.0",
    date: "2026-07-13",
    sections: [
      {
        title: "Fixes",
        items: [
          'App update: "Refresh now" always reloads, even when no update is waiting.',
          "Map shading: keep answered-question elimination masks inside the play area boundary.",
          "Map: keep elimination-mask worker from loading Leaflet in the background thread.",
          "Low battery prompt: tolerate Battery API objects that omit event listeners.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin panel: desktop mission-control layout with live session indicators sorted by recent activity, chip filters, manual refresh, load-more pagination, dense rows, and a player roster in the monitor pane.",
          "Seeker tool panels: drag-to-minimize tracks your finger smoothly and settles with iOS-style motion instead of snapping.",
          "PWA: entry gradient fills the bottom safe-area band on non-map screens.",
          "Motion: smoother route transitions with crossfade reveal and cleaner loading handoff.",
          "Navigation: loading screen shows what you're waiting for with step progress.",
          "Tentacle Answer preview: distinct inner shading for 7+ POI lists and snappier map picks.",
        ],
      },
      {
        title: "Technical",
        items: [
          "Sentry: drop chunk-load, battery, Overpass payload, and invalid Stripe webhook probe noise.",
        ],
      },
    ],
  },
  {
    version: "0.5.14",
    date: "2026-07-13",
    sections: [
      {
        title: "Improvements",
        items: [
          "Startup: branded boot splash paints before the app loads, including offline return visits; shows a retry prompt if the bundle never loads.",
        ],
      },
    ],
  },
  {
    version: "0.5.13",
    date: "2026-07-13",
    sections: [
      {
        title: "Fixes",
        items: [
          "Sign-in and map load no longer log Content Security Policy violations from Cloudflare bot protection inline scripts.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map: reframes when placing tools on the seeker map and in interactive tutorials. Thermometer GPS walks show a distance radar circle and a muted remaining path on the map.",
          "Map: tentacle POI answers shade the play area outside the search disk and non-answered regions inside it; picking a different location updates the elimination preview.",
          "Navigation: repeat in-app route changes skip the loading overlay when the destination is already warm.",
          "UI: prevents accidental text selection across the app shell; chat, legal pages, session codes, and form fields stay selectable.",
        ],
      },
    ],
  },
  {
    version: "0.5.12",
    date: "2026-07-13",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: elimination shading worker runs again under enforced CSP.",
          "Map: location and question tools load map data again (Overpass proxy + App Check under CSP).",
          "Firebase: App Check reCAPTCHA loads under content security policy.",
          "Premium: Google sign-in works again under enforced content security policy.",
          "Premium: Google sign-in falls back to full-page redirect when the popup is blocked.",
          "Premium: sign out from Premium, Create session, and Admin sign-in gates.",
          "Sentry: error reports use a first-party tunnel so browser blockers are less likely to drop them.",
          "Sentry: tunnel POST requests reach the Worker instead of the static asset handler.",
          "Map sync: Retry on the sync rail replays queued map pins after a failed upload.",
          "Map sync: avoid update-depth loop when leaving a session.",
          "Motion: leaving or ending a session from the map no longer leaves the map in back history.",
          "Motion: edge swipe back works with Reduce Motion enabled (instant navigation, no transition).",
          "Presets: saving from Create session keeps region-pack boundaries and transit metro when reloaded.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Motion: route changes show a loading overlay until the destination screen is ready, then play the existing slide transition.",
          "Motion: unified sheet and panel drag physics, iOS-calibrated motion tokens, and expanded tap feedback with Vibration API fallback on web.",
          "Motion: iOS-style route push/pop transitions, global edge-swipe back, and unified session exit so map teardown runs after the home transition.",
          "Motion: retuned mobile sheets, wizard steps, and map panel snap to iOS-calibrated timing on the critical path.",
          "Map sync: queue map pins when the connection is unstable, not only when the browser says offline.",
          "Map sync: clearer offline and unstable connection copy with working Retry guidance.",
          "Map: warn when Firestore offline cache is unavailable on this device.",
          "Create and join: preload game-area map data even when the connection flickers, using cached boundaries when live fetch fails.",
          "Map: cache bundled geo JSON in the service worker after first load for flaky connections.",
        ],
      },
      {
        title: "Technical",
        items: [
          "Offline write queue schema now tags annotation entries for future write kinds.",
          "Sentry: filter Leaflet teardown, App Check invalid-session, and dev HMR refresh noise.",
        ],
      },
    ],
  },
  {
    version: "0.5.11",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: elimination shading worker runs again under enforced CSP.",
          "Map: location and question tools load map data again (Overpass proxy + App Check under CSP).",
          "Firebase: App Check reCAPTCHA loads under content security policy.",
          "Premium: Google sign-in works again under enforced content security policy.",
          "Map sync: Retry on the sync rail replays queued map pins after a failed upload.",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map sync: queue map pins when the connection is unstable, not only when the browser says offline.",
          "Map sync: clearer offline and unstable connection copy with working Retry guidance.",
          "Map: warn when Firestore offline cache is unavailable on this device.",
          "Create and join: preload game-area map data even when the connection flickers, using cached boundaries when live fetch fails.",
          "Map: cache bundled geo JSON in the service worker after first load for flaky connections.",
        ],
      },
      {
        title: "Technical",
        items: ["Offline write queue schema now tags annotation entries for future write kinds."],
      },
    ],
  },
  {
    version: "0.5.10",
    date: "2026-07-12",
    sections: [
      {
        title: "Improvements",
        items: [
          "Presets: star favourites in browse and the create-session picker.",
          "Map: centered question panel titles, smoother panel snap and tool dock selection, tentacle search preview before category pick.",
          "PWA: clearer update notice on phone — waits until your game ends, refresh button only when safe.",
          "Settings: trim duplicate rules summary when editing game rules in the map settings sheet.",
        ],
      },
    ],
  },
  {
    version: "0.5.9",
    date: "2026-07-12",
    sections: [
      {
        title: "Improvements",
        items: [
          "Sessions: inactive games auto-end after 24 hours with no map activity; session codes become reusable sooner.",
          "Admin: desktop monitor pane shows the live map beside the session list on wide screens.",
          "Admin: monitor map includes force end, reset board, cleanup code, and session diagnostics.",
        ],
      },
    ],
  },
  {
    version: "0.5.8",
    date: "2026-07-12",
    sections: [
      {
        title: "Technical",
        items: [
          "Worker typecheck via `tsconfig.worker.json`; CI validates bundles with `wrangler deploy --dry-run`",
          "CSP header is enforcing (was Report-Only); disable public `workers.dev` URL; enable Worker observability",
        ],
      },
    ],
  },
  {
    version: "0.5.7",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Error screens: keep router context so Back home works after a crash",
          "Session reset: reliable host progress reset and stale pending-question guard",
          "Observer map: admin observe frames the session play area instead of 0,0",
          "Map sync: subscription errors no longer thrash Firestore listeners",
        ],
      },
      {
        title: "Improvements",
        items: [
          "PWA: stale route chunks activate the latest app version before reload",
          "PWA: deferred chunk reload runs when you leave the map after an update",
          "PWA: asset requests no longer fall back to the app shell via the service worker",
          "Hider settings: hide clear map when unavailable",
          "Admin: live sessions list scales with bounded concurrency and pagination",
        ],
      },
      {
        title: "Technical",
        items: [
          "Sentry: Web Vitals tracing, session replay, and Firestore permission breadcrumbs enabled in production",
          "Deploy: correct wrangler action command and rename worker deploy script",
          "Firebase: connect Functions emulator in local dev",
          "Motion: decorative animations respect low-power mode independently of essential motion",
        ],
      },
    ],
  },
  {
    version: "0.5.6",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Question wizards: repair panel flex layout so Send to hiders and answer actions stay visible on live map",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Observer map: admin observers see live seeker and hider GPS pins on the session map",
          "Admin: live sessions list sorts by recent activity so active games surface first",
          "PWA: stale route chunks wait until you leave the map screen before reloading",
          "PWA: app updates apply automatically after a session ends on all platforms",
          "Join: newer app versions can join sessions created on older builds",
          "Join: returning players rejoin the same code without a spurious version mismatch",
          "Join: version mismatch messages say whether you need an update or the host should start a new session",
          "Boot: tutorial route loads on demand instead of on first paint",
          "Boot: Firebase storage and callable functions load when first needed, shrinking the opening bundle",
          "Live map: GPS marker keys stay stable across location updates to cut map flicker",
          "Live map: elimination shading runs in a background worker so the map stays responsive during heavy annotation load",
        ],
      },
      {
        title: "Technical",
        items: ["Deploy: frontend static assets now deploy to Cloudflare Workers instead of Pages"],
      },
    ],
  },
  {
    version: "0.5.5",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Radar: pin Send to hiders on the distance step so it stays visible in the wizard panel",
          "Matching: pin Send to hiders on the resolve step so it stays visible in the wizard panel",
          "Thermometer: pin Send to hiders on the placement step so it stays visible in the wizard panel",
          "Tentacle: pin Send to hiders on the locations step so it stays visible in the wizard panel",
          "Home: logo, title, and version clear the top gradient accent on PWA safe-area insets",
        ],
      },
    ],
  },
  {
    version: "0.5.4",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Home: tutorial, admin, and version controls render above the top gradient accent",
          "Observer map: thermometer walk distance uses session units",
          "Hider chat: station truth works when hiding zone is already set, including after rejoin",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Live map: nearby seeker and hider GPS markers merge into one pin with a count tooltip",
          "Live map: hiders and observers see live hider GPS; seekers still see seeker pins only",
          "Thermometer walk map overlay: HUD-styled progress pill, markers, and axis line",
        ],
      },
    ],
  },
  {
    version: "0.5.3",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Boot: home screen loads before Firebase auth finishes instead of a blank navy screen",
          "Boot: Firebase auth falls back when IndexedDB is unavailable on iOS Safari",
          "PWA: stale JavaScript chunks reload once instead of serving HTML for asset requests",
          "PWA: iOS home-screen installs auto-reload for waiting updates outside an active map session",
        ],
      },
    ],
  },
  {
    version: "0.5.2",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Tentacle answer step scrolls with many POI options",
          "PWA update banner on iOS; Reload without force-close",
          "Satellite toggle matches basemap under low power mode",
          "Tutorial split cards equal height; interactive step fits one screen",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Admin: filter live sessions by code, area, or phase; session cards show play area location",
          "Admin observe: join live sessions regardless of app version mismatch",
          "Create session: Premium tier pre-selected for subscription and trial hosts",
        ],
      },
    ],
  },
  {
    version: "0.5.1",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Admin: live sessions show a clear message when the backend is unavailable instead of INTERNAL",
          "Tentacle wizard: answer step scrolls with the commit button pinned at the bottom",
          "Tutorial hub: Markup, Hider, and Extras cards stack in one column",
          "Tutorial preview: committing a practice question locks the wizard and keeps map shading",
          "Tutorial walkthrough: back arrow on screenshot steps; progress counts three walkthrough steps, not the interactive try step",
          "Region presets: bundled park, hospital, museum, and airport lists drop clinics, squares, archives, and private strips",
          "Map: leaving or ending a session clears active tools, annotation UI, and preload jobs",
          "Measuring: bundled park lists for region packs no longer include duplicate or non-park entries (Portland GIS cleanup and dedup across presets)",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Session settings: host can reset all session progress while keeping the same code and roster",
          "Home: entry screen locks to the viewport without phantom scroll under the top accent bar",
          "Premium: home and create session reuse cached entitlement state across navigation",
          "Motion: low power mode still shows sheet and panel enters; decorative motion stays off",
        ],
      },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-07-12",
    sections: [
      {
        title: "Improvements",
        items: [
          "Motion: sheets, panels, and wizards use CSS animations only; low power mode and reduced motion still turn off decorative motion",
          "Map: elimination shading recomputes faster after each answer",
          "Tutorial: thermometer walkthrough uses live wizard, split panel, and map previews instead of PNGs",
          "Tutorial: interactive intro lets you try the wizard, then choose Got it or See walkthrough",
          "Tutorial: questions hub highlights the next question and shows a progress rail per type",
        ],
      },
    ],
  },
  {
    version: "0.4.8",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Question wizards: panels stay open on launch; expand works after pan or drag minimize",
          "Question wizards: taller scrollable panels so thermometer and chip steps are not clipped",
          "Wizards: back and next controls sit beside the step dots instead of a full-width footer row",
          "Tutorial: screenshot borders hug images; cards use full phone height with spaced body copy",
          "Tutorial: questions hub is a single-column scrollable list with title, summary, and progress",
        ],
      },
    ],
  },
  {
    version: "0.4.7",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Wizards: swipe between steps works on buttons, screenshots, and inputs; step nav stays visible",
          "Tutorial: back and next icon controls on every step; screenshots no longer push nav off screen",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Wizards: full-width step slide on capable devices; slimmer map panels with auto-peek on placement steps",
          "Tutorial: tighter hub and step layout that fits one screen without scrolling",
          "Map settings: distance unit and map style pickers use the same pill segment control as other settings tabs.",
          "Motion: smoother transitions on capable devices; app falls back to lightweight CSS animations when CPU, memory, network, or frame rate is constrained.",
          "Motion: sheet and panel drag gestures use Framer on capable devices; shared sheet titles and tool dock highlight animate on top-tier devices.",
          "Join and feedback screens: press feedback on primary actions and GitHub links.",
        ],
      },
      {
        title: "Technical",
        items: [
          "Components: shared primitives for advanced settings, map alerts, OAuth sign-in, and tool wizards; split large tool panels, edit sheet, map chrome, and route screens.",
        ],
      },
    ],
  },
  {
    version: "0.4.6",
    date: "2026-07-12",
    sections: [
      {
        title: "Fixes",
        items: [
          "Session join: block version-gate bypass when returning member UID is not locally persisted; members-only session reads",
          "Auth: premium and proxy paths wait for restored sign-in; game paths no longer mint anonymous users after auth timeout",
          "Stripe billing: clear subscription fields when replacing a stale test-mode customer after live cutover",
          "Session heal: one membership heal path removes ghost UIDs when auth drifts on resume",
          "Create session: keep the back button and logo below the status bar clock and battery",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Prince Rupert: ship real BC Transit GTFS bundle (109 stops, 8 routes)",
          "Map, create session, and measuring tool: split large route and hook files for maintainability",
        ],
      },
      {
        title: "Technical",
        items: ["GTFS builds: strip UTF-8 BOM from BC Transit CSV exports before parsing"],
      },
    ],
  },
  {
    version: "0.4.5",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Premium checkout: fix billing error after switching to live Stripe; show a clear message when checkout fails",
          "Premium checkout: stay signed in after Stripe redirects back to the app",
          "App updates: keep Google and email sign-in after reload or PWA update",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Recommended presets: add Prince Rupert, BC with neighbourhood boundaries, bundled POI, and BC Transit.",
        ],
      },
    ],
  },
  {
    version: "0.4.4",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Home and map: resume rejoins automatically when sign-in changed but the session is still active",
          "Map HUD: sync, preload, and timer popovers open again while chat or settings is up",
          "Radar: block custom CHOOSE distances above the game-size preset cap at commit",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Recommended games: Portland, Maine with Greater Portland metro, five council districts, and GP Metro bus transit matching.",
          "Recommended games: Portland, Maine metro adds Cape Elizabeth, Scarborough, and Yarmouth; measuring and tentacles merge bundled park POI from city GIS.",
          "Play area outline: drop spurious interior rings after unioning bundled admin boundaries (Portland, Maine and other multi-municipality presets).",
          "Region-pack sessions: refresh bundled play area and matching categories when geo assets change instead of using stale Firestore copies.",
          "Tool panels: show the question name (Matching, Radar, Measuring, and others) in the panel header",
          "Radar: distance picker shows only presets allowed for the session game size",
          "Recommended games: derive game size from each preset play area instead of defaulting to medium",
          "Tutorial: hub and steps fit one screen without scrolling; screenshots fill the frame; tap to enlarge",
          "Wizards: swipe left or right between steps in question tools, hider zone, and tutorial",
          "App: pinch zoom no longer zooms menus and tutorial pages; map zoom unchanged",
        ],
      },
    ],
  },
  {
    version: "0.4.3",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Join: honor the role you pick when joining, including a second hider in the same session",
          "Custom games: fix scrolling on the presets list when content exceeds the screen",
          "Premium recovery: require verified email before merging purchases from another account",
          "Preset games: show a map warning when bundled admin categories fail to load",
          "Premium sign-in: show an error when purchase recovery fails; note when credits move from a previous device",
          "Create session: disable Confirm while the premium sign-in gate is visible",
          "Premium trial: block start when your Stripe subscription payment is past due",
          "Map: radar and tentacle circles use stored answer radius when older questions lack radius metadata",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Tentacles: committed questions show the search radius circle on the map",
          "Tentacles: elimination shading matches the full search disk minus the answered location",
          "Tentacles: map preview circle waits until a category is chosen",
        ],
      },
      {
        title: "Technical",
        items: [
          "CI: skip manual tutorial screenshot capture specs in default e2e runs",
          "Deploy: billing client changes trigger a functions deploy before the frontend ships",
        ],
      },
    ],
  },
  {
    version: "0.4.2",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Tutorial: drop redundant answer wizard steps; solo vs hiders split covers the final panel",
          "Measuring tutorial: fix hiders split screenshot that showed a geo lookup error instead of Send to hiders",
          "Tutorial screenshots: each question type starts on a clean map instead of carrying over the previous question",
          "Question tutorials: add a full-map step after solo vs hiders and before the zoomed close-up",
          "Radar: show the committed range circle on the map, not just the center dot",
          "Tentacles: committed questions show the search radius circle on the map",
          "Tentacles: elimination shading matches the full search disk minus the answered location",
          "Tentacles: map preview circle waits until a category is chosen",
          "Question tutorials: photo map step waits for unread chat badge; radar hiders split shows Send to hiders; map close-ups include elimination fill",
          "Tutorial: cap screenshot width to phone size on desktop so images are not oversized",
          "Tutorial: replace On the map with a Questions hub; each question type has its own wizard and map walkthrough",
          "Tutorial: reviewing a completed section starts at step 1; last step offers the next section or hub",
          "Tutorial screenshots: show real map tiles instead of broken red placeholders",
          "Custom games: fix scrolling on the presets list when content exceeds the screen",
          "Settings panel: fix tab content showing through above the header while scrolling",
          "Create session: pin the back button in the setup sheet so it stays readable and content does not scroll behind it",
          "Entry screens: show the Jet Lag logo and back control together in a fixed top header on create, join, tutorial, feedback, premium, and custom games",
          "Create session: move the header above the map; back control is plain text without a chrome border",
          "Create session: shrink the preview map to about one third of the screen so the setup sheet has more room",
          "Hider dock: match icon sizes across all dock buttons",
          "Hiding zone wizard: method step no longer preselects Station",
          "Premium recovery: require verified email before merging purchases from another account",
          "Premium sign-in: sign in to your existing Google or email account when returning on a new device instead of showing credential-already-in-use",
          "Preset games: show a map warning when bundled admin categories fail to load",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Changelog: older releases collapse by default; tap Show to expand",
          "Tutorial: sectioned walkthrough from Home with screenshots for every map tool",
          "Hiding zone wizard: step-by-step flow for station vs map placement, larger station list, peek label and close on the panel",
          "Premium sign-in: show an error when purchase recovery fails; note when credits move from a previous device",
          "Create session: disable Confirm while the premium sign-in gate is visible",
          "Legal: Privacy Policy and Terms of Service pages with links from Home and Premium sign-in",
          "Home: Premium button shows your plan and renewal date when you have a subscription or lifetime access",
          "Home: Premium button uses blue styling when you have session pack credits but no subscription",
          "Premium page: session packs and unlimited hosting in tabs with a denser layout so less scrolling is needed",
          "Premium trial: one 7-day free trial with no Stripe checkout; unlimited hosting ends when the trial expires unless you buy packs or subscribe",
          "Premium session packs: credits stay on your account while a trial or subscription is active and return when unlimited hosting ends",
          "Create session: show the Premium tier only when you have a subscription, free trial, or lifetime access",
        ],
      },
      {
        title: "Technical",
        items: [
          "Premium recovery: paginate Stripe customer lookup, rate-limit recovery calls, skip already-migrated accounts",
          "Map preload: resolve bundled matching areas once through session rules",
        ],
      },
    ],
  },
  {
    version: "0.4.1",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: auto-reload once when a lazy route chunk fails to load after deploy",
          "Matching and Measuring: bundled preset games show local admin categories (borough, ward, LEA) again",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Premium purchases: sign in with email, Google, or Apple before checkout so credits follow your account across devices.",
          "Matching: transit_line uses full GTFS stop and route graphs for London, NYC, Dublin, SF, and Chicago",
          "Live transit: Chicago premium sessions load CTA bus and L train positions through the vehicles proxy",
          "Sea level measuring: USGS EPQS elevation for US play areas with Open-Meteo fallback elsewhere",
          "NYC region pack: bundled Wikidata POI lists for museums, parks, hospitals, and other measuring categories",
          "London and Dublin region packs: bundled Wikidata POI lists for measuring and tentacle categories",
          "Tentacles: merge bundled museum and hospital POIs when a region pack is set",
          "Premium sessions: Overpass proxy uses a priority queue and server-side warm preload when the game area is set",
        ],
      },
      {
        title: "Technical",
        items: ["Cloud Functions: Sentry release tag reads version from functions package.json"],
      },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "PWA: poster background fills the home-indicator zone on entry screens",
          "Map: top safe-area uses solid app background instead of map tiles behind the status bar",
          "Map: map extends to the bottom of the screen; tool dock floats above the home indicator",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Premium billing: Stripe checkout for session packs, monthly and yearly unlimited, lifetime access, and a 7-day subscription trial",
          "Create session: paid hosts unlock premium without an access code; access codes still work for beta hosts",
          "Home: Premium page lists plans and shows your remaining sessions or subscription status",
        ],
      },
      {
        title: "Technical",
        items: [
          "Cloud Functions: Stripe webhooks, checkout, billing portal, and paid premium session creation",
        ],
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-07-11",
    sections: [
      {
        title: "Improvements",
        items: [
          "Recommended games: Hide + Seek show metros for NYC, London, Tokyo, Osaka, Zürich, and Lucerne",
          "Bundled presets: borough and ward play areas with local admin matching for each metro",
          "Create session: recommended presets set game size, distance unit, expansion pack, and transit metro where supported",
        ],
      },
    ],
  },
  {
    version: "0.2.4",
    date: "2026-07-11",
    sections: [
      {
        title: "Fixes",
        items: [
          "Matching wizard: step stays put when you pan the map",
          "Tool panel: stays collapsed after pan if you minimized it first",
          "Map clicks: wizard anchor step only; no accidental reset mid-flow",
          "Dublin games: hide country and province admin borders in matching and measuring",
          "Dublin county: play area size uses the full county boundary, not the first polygon slice",
          "Dublin county: play area outline no longer draws internal council seams when admin borders are off",
          "Play area mask: stroke only outer rings; no hole or tint edge lines on complex boundaries",
          "Admin boundaries: Dublin games only load local authority and LEA reference lines",
          "Admin divisions: hide border options until play-area counts finish loading",
          "Photo tool: no stale finish-open-question warning when nothing is pending",
          "Measuring: drop duplicate coastline distance line in the preview",
          "Seeker map: your location dot renders above other markers with a You label",
          "Photo uploads: refresh auth token before upload; default JPEG type when the file has none",
          "PWA: fill safe-area band on Home and Join with the app background",
          "Custom measure geometry: fix crash when advanced settings list is missing",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map settings: optional admin boundary reference layer (off by default)",
          "Admin boundaries: level-weighted strokes; readable on satellite basemap",
          "Tool previews: admin border overlays match standard and satellite basemap",
          "Chat badge: larger count pill with pulse on new messages",
          "Hider map: bottom dock matches seeker tool dock layout and safe-area",
          "Thermometer walk: start and live markers, distance label, satellite-aware line",
          "Map controls: zoom and basemap sit higher when the tool panel is minimized",
        ],
      },
      {
        title: "Technical",
        items: ["Error reporting: filter QuotaExceededError noise"],
      },
    ],
  },
  {
    version: "0.2.3",
    date: "2026-07-10",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: tool dock safe-area band no longer adds a dark empty stripe below icons on iPhone",
          "Photo uploads: confirm hider access against the server before upload",
          "Photo uploads: clearer errors when sign-in and session membership diverge",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Custom games: search presets by name or place; results show in a flat list while you type",
        ],
      },
    ],
  },
  {
    version: "0.2.2",
    date: "2026-07-10",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map: compact tool dock height on iPhone no longer stacks icon row and safe-area padding",
          "Map: tool panel minimizes instantly when panning and stays pinned to the screen bottom while the dock hides",
          "Photo uploads: fix production Storage permissions so hiders can upload on mobile",
          "Photo uploads: accept gallery picks with missing file types; clearer unsupported format errors",
          "Photo uploads: remove orphaned files when saving the answer fails",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Dublin games: built-in presets with local authority and local electoral area matching",
          "Dublin presets: play areas use exact council boundaries instead of rectangular boxes",
          "Recommended games: browse bundled presets in a collapsible continent → country → region tree",
          "Matching and Measuring: admin division levels appear only when the play area has at least two divisions",
        ],
      },
      {
        title: "Technical",
        items: ["Backend deploy: include Firebase Storage rules with Firestore and Functions"],
      },
    ],
  },
  {
    version: "0.2.1",
    date: "2026-07-09",
    sections: [
      {
        title: "Fixes",
        items: [
          "App: fix blank screen on load from update banner outside the router",
          "Time traps: hiders can place traps without permission errors",
          "Photo uploads: heal session membership on storage denial with stronger retry",
          "Map: dock safe-area fix removes gap below the tool bar",
          "Map: tool dock sits flush on iPhone home-screen installs without a double bottom bar",
          "Home: safe-area background no longer shows a blue bar on notched devices",
          "Map: sync and preload beacons sit flush below the status bar on notched iPhones and when two timers stack",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Join: new players must match the session app version; existing members can continue after updating",
          "Join: fix permission errors when joining a session as hider or seeker",
          "Presets: older saved presets migrate on load; unmigratable presets show a review banner",
          "Map nav: fixed top-left home and back links; sync and preload status as compact beacons",
          "Time trap panel: map pan and zoom work while the panel is open",
          "Preset list: card-style rows with expansion badges and clearer actions",
          "Advanced settings: collapsible sections with expansion and custom pack detail panels",
          "Create session: preset picker above game size; tentacle radius labels use your distance unit",
          "Map preload beacon: refresh icon matches HUD chrome and spins while map data loads",
          "Map preload panel: progress bar, broadcast title, and dismiss action aligned with sync status popover",
          "Map HUD: borderless home button stays centered as the status bar grows; preload refresh beacon matches sync size with solid icon",
        ],
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-07-09",
    sections: [
      {
        title: "Fixes",
        items: ["Feedback: bug and idea links use GitHub Mobile-friendly issue templates"],
      },
      {
        title: "Improvements",
        items: [
          "Expansion Pack Vol. 1: host toggle, time trap placement on valid transit stations, and searchable curse reference (30 curses, rules text only)",
          "Advanced settings: custom question pack (7-Eleven, letter zone, major city, etc.), custom LineString/Polygon measuring geometry import, and optional question preview before send",
          "Map tools: copy anchor coordinates in matching and measuring wizards; default catalogs stay official base-game only unless hosts opt in",
          "Hider map: expansion actions grouped in one menu; time trap search has labeled field and empty-state guidance",
          "Copy coordinates: larger tap target with copy failure feedback",
          "Advanced settings: expansion toggles grouped in a fieldset",
        ],
      },
    ],
  },
  {
    version: "0.1.7",
    date: "2026-07-09",
    sections: [
      {
        title: "Fixes",
        items: ["Feedback: GitHub bug and idea links open the structured templates"],
      },
      {
        title: "Improvements",
        items: [
          "Feedback: separate bug reports and improvement ideas; browse existing threads before posting",
        ],
      },
    ],
  },
  {
    version: "0.1.6",
    date: "2026-07-09",
    sections: [
      {
        title: "Fixes",
        items: [
          'Timer: host leave pauses Firestore timer; guests see "Syncing timer…" while the session timer loads',
          "Photo uploads: wait for role sync; retry once on storage denial; clearer error copy",
          "Tentacles: committed out-of-reach answers shade the full search disk on the map",
        ],
      },
      {
        title: "Improvements",
        items: [
          "End game: hiders can decline; seekers and hosts can cancel; clear map and reset board disabled during end game",
          "Radar: pick a distance before sending; multiplayer sends on the distance step",
          "Question tools: open in preview while another question is pending",
          "Sync rail: link-lamp on the map top-right; tap opens a compact sync status popover",
          "Chat: unread count on the dock badge; system game events count as unread",
          "Hider map: banner when GPS shows you outside your hiding zone after the hiding period",
          "Settings: leave session navigates home instead of the create flow; leave locally without ending the game for others; create session back link to home",
          "Preload: cancels background jobs when the app is hidden",
        ],
      },
    ],
  },
  {
    version: "0.1.5",
    date: "2026-07-08",
    sections: [
      {
        title: "Improvements",
        items: [
          "Sheets: swipe down or scrim tap to dismiss; exit animations on map and home overlays",
          "Tool panel: drag handle with live feedback; dock highlight follows the active question tool",
          "Home → Map: view transition on session code when motion is enabled",
          "Map load: HUD skeleton instead of plain loading text",
          "Low power mode and reduced motion: instant transitions, no drag springs",
        ],
      },
    ],
  },
  {
    version: "0.1.4",
    date: "2026-07-08",
    sections: [
      {
        title: "Improvements",
        items: ["Web analytics: optional GA4 page views in production"],
      },
      {
        title: "Technical",
        items: [
          "Functions: Firestore-backed rate limits on Overpass, transit, and vehicle proxies",
          "Functions: grantAccess failure throttling survives cold starts",
          "Release tooling: Changesets versions package.json and syncs in-app changelog",
        ],
      },
    ],
  },
  {
    version: "0.1.3",
    date: "2026-07-08",
    sections: [
      {
        title: "Fixes",
        items: [
          "Create session: panning after place search keeps the searched boundary",
          "Photo answers: upload re-checks server role; clearer denial messages",
          "Questions: timers start and block new questions until the current one finishes",
          "Thermometer: GPS track completes without Firestore errors",
          "Sea level measuring: preview no longer shades the full play area at highest elevation",
          "Tentacle: choose a category before map preview loads",
          "Tentacle: Next works on anchor step before you pick a category",
          "Thermometer: manual pins send one answer prompt in multiplayer",
        ],
      },
      {
        title: "Improvements",
        items: [
          "End game: hiders accept before the hiding zone reveal applies",
          "PWA updates: clearer reload banner",
          "Transit map: distinct stop icons per mode",
          "Hiding zone confirm no longer posts to seeker chat",
          "Thermometer wizard: movement-neutral copy and clearer distance step layout",
        ],
      },
      {
        title: "Technical",
        items: [
          "Firestore: allow answerableAt patch on pending questions; end-game request and accept rules",
        ],
      },
    ],
  },
  {
    version: "0.1.2",
    date: "2026-07-08",
    sections: [
      {
        title: "Fixes",
        items: [
          "Map screen: fix render loop that blocked session create and the tool dock",
          "Photo answers: hider can submit photo and cannot-answer replies in game chat",
          "PWA updates: skip broken service worker refresh on iOS Safari",
          "Map sync: stop reporting expected permission errors to Sentry",
        ],
      },
      {
        title: "Technical",
        items: ["E2E: refresh visual baselines and align smoke session timeouts"],
      },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-07-07",
    sections: [
      {
        title: "Fixes",
        items: [
          "Seeker map: pan and zoom no longer snap back on every sync",
          "Thermometer: distance step comes first; Start walk works after picking a distance",
          "Thermometer: Start walk shows errors in the panel and works in solo sessions",
          "Matching and measuring: map previews stay blank until you pick a category",
          "Tool dock: More menu closes an open question panel",
          "Status bar: game timer sits on the right after the round starts",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Error reporting: Sentry captures map crashes",
          "Config validation: startup checks catch incomplete Firebase or proxy env settings",
          "Session data: Firestore session, annotation, and question payloads validated on read",
          "Security: content security policy runs in report-only mode before enforcement",
        ],
      },
      {
        title: "Technical",
        items: [
          "Timer display: shared date-fns clock formatting helpers",
          "E2E: Playwright visual baselines for home and join screens",
          "Functions: Zod validation on transit and Overpass proxy inputs",
        ],
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-07-07",
    sections: [
      {
        title: "Fixes",
        items: [
          "Photo uploads: clearer permission errors and hider role checks before upload",
          "Matching wizard: category dropdown selection works reliably on mobile",
          "Metric sessions: radar defaults to 1 km; tentacle copy and distance labels use session units",
          "Question send: answer timer starts only after the question fully syncs",
          "Sea level measuring: send blocked until elevation region is ready",
        ],
      },
      {
        title: "Improvements",
        items: [
          "Map pan hides tool panels without clearing your in-progress draft",
          "Drag tool panel handle down to minimize; tap the pill to expand again",
          "Wizard steps start with anchor / location before question options",
          "End game moved to More tools menu",
          "Single question timer in the top status bar (removed map duplicate)",
          "Reworked GPS anchor button and compact Home feedback link",
          "PWA update toast when a new version is available",
          "Create session: square, circle, or polygon play-area shapes with a clearer map boundary",
          "Create session and presets: fullscreen map for framing the game area",
          "Presets: save a framed game area from the editor",
          "Presets: search for a place when setting the play area",
          "Fullscreen play-area map: searched places show exact boundaries like the game map",
        ],
      },
      {
        title: "Technical",
        items: [
          "Spatial Voronoi and geodesic buffers for more accurate elimination zones (matching & tentacles)",
        ],
      },
    ],
  },
];
