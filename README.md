# WARP Mission Control

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-20bfff?logo=github)](https://ejxyz.github.io/warp-mission-control/)

**Weather Anomalies Research Platform — Hybrid Color Build**

🔗 **Live demo:** https://ejxyz.github.io/warp-mission-control/

## Live map layers

Under **Layers**: satellite and infrared (NOAA nowCOAST, GOES), lightning strike density
(nowCOAST, 15 minutes), rain totals (MRMS via Iowa Environmental Mesonet) and wind
(Open-Meteo model values, free for non-commercial use). All start switched off.

## Overview

WARP Mission Control is a browser-based situational-awareness dashboard that visualizes
weather anomalies and hypothetical electromagnetic-pulse (EMP) events across North America
on a single interactive map. It brings two very different kinds of information into one view
— **real, observed weather hazards** and **modeled "what-if" pulse scenarios** — so a user
can begin to reason about risk and resilience for critical infrastructure. It presents like
an operational mission-control console, but it is a concept/research build, not an
authoritative forecasting product.

Its central design principle is a **strict, enforced separation between real and simulated
data**: every object carries a provenance tag (`observed` / `forecast` / `simulated`) that
is validated in the data model and surfaced throughout the UI. This is the foundation for the
longer-term goal — a platform for **infrastructure hazard and resilience assessment**, where
real feeds and modeled effects can be examined side by side without ever being confused.

It's built dependency-free with vanilla HTML/CSS/JS ES modules (no framework, no build step),
[Leaflet](https://leafletjs.com/) for mapping and [Chart.js](https://www.chartjs.org/) for
analytics, on top of a source-abstraction data layer that ingests live
[NWS/NOAA](https://www.weather.gov/documentation/services-web-api) alerts.

📖 See **[ABOUT.md](ABOUT.md)** for the full description (what it is, why it was built, and how).

> ⚠️ **Real vs. simulated data are kept strictly separate.** Storms can come from the
> live [NWS/NOAA API](https://www.weather.gov/documentation/services-web-api) (real,
> US-only) **or** from built-in concept data. **EMP (electromagnetic-pulse) sources are
> always hypothetical/simulated** — they are not real and are never sourced from NWS.
> Every object carries a provenance tag (`observed` / `forecast` / `simulated`) and
> simulated objects are visibly marked **SIM**.

## Live updates

Live NWS alerts are the default. The app checks every 60 seconds, pauses while the
tab is hidden, and catches up when you return. If a refresh fails, the last real
alerts stay on screen marked **Stale**. Use the panel on the map to switch data
source or refresh now.

Where NWS reports storm motion, cards show heading, speed, gust and hail, and
the map draws the next hour if that motion holds (an estimate, not a forecast).
The trail behind a storm covers only the time the page has been open. Sort by
latest, severity or distance. The layout works on phones.

**Doppler radar** (NEXRAD mosaic, US only) overlays the map in live modes. **My
area** centers on you and lists every NWS alert for your location, including
zone-wide watches that have no map shape.

## Layout and location

The default **Calm view** puts the map first; Layers, Stats and More hold the
rest. The **Classic view** button restores the previous screen. **Use my
location** sorts every listed alert by distance and shows the ones covering you.
Location stays in the browser, except that coordinates are sent to NWS
(api.weather.gov) to look up your alerts. Coverage is US only.

Type a **ZIP code** to set your area without sharing location (looked up with
api.zippopotam.us), or pick a **state** to list only that state's alerts.

## Deploy on Netlify

Import this repository in Netlify ("Add new project" → "Import an existing
project"). No build command; publish directory is the repository root. On a
`*.netlify.app` address, NHC tropical cyclones load through the rewrite in
[`_redirects`](_redirects), so the Cloudflare Worker is not needed.

## Data sources

The app loads through a source abstraction (`js/datasource.js`) with three modes:

| Mode   | Storms                                  | EMP sources        |
|--------|-----------------------------------------|--------------------|
| `mock` | built-in concept data (SIM)             | concept data (SIM) |
| `nws`  | live **NWS alerts** (real, US)          | none               |
| `both` | live NWS alerts (real, US)              | concept data (SIM) |

Live "real weather" currently comes from **NWS active alerts**
([api.weather.gov](https://www.weather.gov/documentation/services-web-api)) —
tornado/severe-thunderstorm/hurricane/etc. alerts, US-only. Warnings are tagged
`observed`, watches `forecast`. *(Verified working live against the real API.)*

### NHC tropical cyclones — live via a proxy (opt-in)

The app includes an NHC adapter ([`sources/nhc.js`](js/sources/nhc.js)) that maps
[CurrentStorms.json](https://www.nhc.noaa.gov/CurrentStorms.json) into live cyclone
entities. It's **off by default** because `nhc.noaa.gov` serves that file **without an
`Access-Control-Allow-Origin` header**, so a browser on a static-site origin (like GitHub
Pages) can't fetch it directly — the request fails with a CORS error. (`curl` works because
it ignores CORS; only browsers enforce it.)

A ready-to-deploy **Cloudflare Worker** proxy is included in [`proxy/`](proxy/) — it fetches
the NHC JSON server-side and re-serves it with CORS headers. Deploy it (see
[`proxy/README.md`](proxy/README.md)), then point the app at it:

```js
WARP.setNhcProxy('https://warp-nhc-proxy.<your-subdomain>.workers.dev/');
WARP.setMode('nws');   // or 'both' — live cyclones now load alongside NWS alerts
WARP.setNhcProxy(null); // disable again
```

The proxy URL is remembered across reloads (localStorage).

> **Approximate tracks:** even via a proxy, NHC's official forecast cone/track are only
> published as KMZ/shapefile (also without CORS). So each cyclone's forward track is
> *synthesized* from its reported motion vector (`movementDir` + `movementSpeed`) and
> clearly marked *approximate — not the official NHC cone* (faint/finely-dashed, with an
> inspector note). A real-cone source could slot in later behind the same entity shape.

If a live source fails, the app falls back to concept data (Mode shows `Fallback`); when
NHC is parked the on-screen status notice says so, so missing cyclones are never silently
implied to be "no storms."

Default is `both`. Switch at runtime from the browser console (no rebuild):

```js
WARP.setMode('nws');   // live NWS alerts (US only); NHC parked unless a proxy is set
WARP.setMode('both');  // live NWS alerts + simulated EMP sources
WARP.setMode('mock');  // concept data
```

If a live fetch fails, the app **falls back to concept data** and flags the Mode
telemetry as `Fallback` rather than showing an empty/broken screen. NWS coverage is
US-only, so storms outside US jurisdiction won't appear in `nws`/`both` modes.

## Features

- 🗺️ **Interactive map** (Leaflet + ArcGIS satellite/reference basemaps) with country and state labels
- 🌀 **Animated storm markers** for hurricanes and tornadoes, with historical tracks and forecast cones
- 📊 **Live charts** (Chart.js): intensity-over-time and pulse-impact
- ⚡ **Pulse fields**, lightning, cloud overlay, and a "Tornado Alley" region
- ⏱️ **Timeline playback** with play/pause/step and adjustable simulation speed
- 🎛️ **Layer manager**, **scenario manager**, and **pulse manager** side panels
- 🪟 Modal workspaces for GIS, Simulation, Pulse Lab, Analytics, Scenarios, 3D viewer, and reports
- 🟧 **Real NWS warning-area polygons** drawn on the map (the actual alert geometry, not a centroid dot)
- 👥 **People-in-harm's-way estimate** per live alert — the population inside the warning polygon
- 🏥 **Critical-facilities exposure** — hospitals/schools/fire/police/shelters/care homes inside a warning area (live OpenStreetMap data)
- 🧭 **Triage view** — active alerts ranked by a transparent, explainable exposure score
- 📄 **Situation Report** — one-click printable/PDF summary of active alerts, exposure, and triage ranking
- ⚡ **EMP scenario exposure** — a simulated pulse's affected radius run through the *same* real exposure engine (people + facilities in range), as a clearly-labeled what-if

### People-in-harm's-way (life-safety)

For each live NWS alert, WARP draws the **real warning-area polygon** and estimates the
**number of people inside it** — the signal that turns "a warning polygon" into "≈ N people
at risk here."

Two population sources exist behind a pluggable interface (`setPopulationSource`); numbers
are always shown as "≈ N (est.)" and must never be treated as authoritative counts:

- **Placeholder (default)** — [`js/population.js`](js/population.js): polygon area × average
  US density. Order-of-magnitude only, *not* spatially aware. Fine for a demo, honest but crude.
- **US Census (real data, opt-in)** — [`js/sources/census.js`](js/sources/census.js): samples
  points inside the warning polygon, reverse-geocodes each to its **county** (Census Geocoder),
  pulls real **county populations** (Census ACS), and apportions them by the polygon's area
  share of each county. Browser-only (both Census APIs are CORS-enabled — **no backend**), US-only.

Enable the real Census source at runtime from the console:

```js
WARP.useCensusPopulation();       // switch to real US Census county estimate
WARP.useCensusPopulation(false);  // revert to the placeholder
```

> ⚠️ **Still an estimate, even with Census data.** County population is treated as uniform
> within each county, so a polygon clipping a dense city corner of a mostly-rural county is
> over/under-counted, and accuracy depends on sampling resolution. It is grounded in real
> county counts (a big step up from area×density) but is **not** a per-person census of the
> polygon. A finer gridded source ([WorldPop](https://www.worldpop.org/) /
> [NASA SEDAC GPW](https://sedac.ciesin.columbia.edu/)) could slot in behind the same interface.

### Critical-facilities exposure

For a live alert, WARP also finds the **real critical facilities inside the warning polygon** —
hospitals, schools, fire stations, police, emergency shelters, and care/nursing homes — and
shows a per-type count (e.g. "2 × Hospital · 5 × School") in the inspector, a badge on the
storm card, and dots on the map. Facilities are sourced live from **OpenStreetMap** via the
[Overpass API](https://overpass-api.de/) (real data, no key, works in-browser) and counted by
true point-in-polygon, so only facilities *actually inside* the warning area are included.

> ⚠️ **OpenStreetMap coverage varies by region** (good in cities, patchier rural), so this is
> best-available open data, **not an exhaustive registry** — a facility missing here does not
> mean it isn't there. It's built behind a pluggable interface
> ([`js/facilities.js`](js/facilities.js), `setFacilitiesSource`) so an authoritative source
> (e.g. US [HIFLD](https://hifld-geoplatform.hub.arcgis.com/)) can replace it later.

### Triage — ranking what to look at first

The **Triage** tab ranks active alerts by combined **exposure**, so attention goes to the
highest-impact hazard first. The score ([`js/triage.js`](js/triage.js)) is a **transparent,
explainable** heuristic — not a black box and not an official risk index. It combines:

- real NWS **severity / urgency / certainty**,
- the **estimated** people-in-area figure (clearly flagged as an estimate), and
- the real **critical-facility** count (hospitals & care homes weighted highest for
  evacuation difficulty).

Every row shows its **score breakdown** (hover to see each factor's points, and whether that
factor is *real* or *estimated*), so a user can judge the ranking rather than trust a number
blindly. The component weights are exported (`WEIGHTS`) and inspectable. A high score is a
prompt to look closer — and a low score never means an area is safe.

### Situation Report (export)

The footer **Report** button generates a **self-contained Situation Report** — it computes
exposure for the active alerts, then opens a clean, printable document (use the browser's
**Print → Save as PDF**) summarizing: the data source + provenance, a life-safety disclaimer,
the triage-ranked alerts, and per-alert detail (area, headline, estimated people, critical
facilities, exposure score). It carries the same honesty as the app — people figures are
labeled *estimated*, real vs. simulated counts are shown, and untrusted alert text is escaped.
Built as a pure function ([`js/report.js`](js/report.js), `buildReportHtml(appData)`) so it's
testable and deterministic.

### EMP scenario exposure (simulated what-if over real data)

EMP (electromagnetic-pulse) sources are **always simulated** — a hypothetical scenario
layer, never a real event. But their *exposure footprint* is run through the **same engine**
used for weather alerts: an EMP's affected radius is turned into a polygon
([`circleToPolygon`](js/population.js)) and passed to the real population and facilities
estimators. So opening an EMP shows **"if a pulse of this radius occurred here, ≈ N people
(est.) and these critical facilities fall within range"** — real exposure data under a clearly
labeled hypothetical hazard. The pulse stays tagged `simulated` throughout; only the
exposure lookup uses real Census/OpenStreetMap data.

WARP is a **situational-awareness aid, not an official warning system** — a persistent
in-app disclaimer states this, links to the [National Weather Service](https://www.weather.gov/),
and reminds users that the absence of an alert here does not mean an area is safe.

## Running it

The app is built from **ES modules**, so it must be served over HTTP — opening
`index.html` directly via `file://` will not work (module requests are blocked by CORS).

```bash
# serve locally, then visit http://localhost:8000
python3 -m http.server 8000
```

An internet connection is required — the map tiles, US-state borders GeoJSON, and the
Leaflet / Chart.js libraries are loaded from CDNs at runtime.

## Project structure

```
index.html      # markup + CDN <script>/<link> tags, loads js/main.js as a module
styles.css      # all styles
js/
  main.js       # entry point — loads data, then initializes modules in order
  model.js      # normalized entity model + provenance contract (the data spec)
  datasource.js # source manager (mock | nws | both) with fallback on failure
  sources/
    mock.js     # built-in concept data, normalized as simulated entities
    nws.js      # api.weather.gov active-alerts adapter (observed/forecast)
    nhc.js      # NHC CurrentStorms.json adapter (live cyclones; approximate tracks)
    census.js   # real US Census county population source (opt-in; area-weighted)
  data.js       # raw concept data (storms, pulses) + SVG icons — mock input only
  population.js # people-in-harm's-way estimator (pluggable; placeholder default)
  facilities.js # critical-facilities exposure (pluggable; OpenStreetMap default)
  triage.js     # transparent exposure scoring + batched exposure computation
  report.js     # printable Situation Report builder (pure buildReportHtml)
  state.js      # shared mutable runtime state (sim flags, layers, refs, appData)
  modal.js      # accessible modal dialog (focus trap, Escape, ARIA)
  details.js    # storm / EMP / state detail modals (with provenance banner)
  charts.js     # deck charts (intensity, EMP impact) + shared axis config
  panels.js     # storm list, mission summary, EMP manager, imagery thumbs
  map.js        # Leaflet map, markers, tracks, cones, lightning, layer toggles
  timeline.js   # playback clock, animation loop, transport controls
  workspaces.js # full-panel tab workspaces (GIS / Simulation / Pulse Lab / ...)
  nav.js        # nav tablist, footer mode strip, scenario buttons
```

## Tech

- [Leaflet 1.9.4](https://leafletjs.com/) — mapping
- [Chart.js 4.4.1](https://www.chartjs.org/) — charts
- Vanilla HTML/CSS/JS ES modules — no build step


## Known limitations / tech debt

- **Single basemap, no fallback.** The map uses one ArcGIS `World_Imagery` tile
  layer with no error handling or alternate source. If that tile server is briefly
  slow or unreachable, tiles fail silently and the map can render blank until a
  reload. Observed once as a transient one-off (not reproducible; tiles normally
  load fine). *Deferred hardening:* add a fallback basemap (e.g. OpenStreetMap),
  a `tileerror` handler, and an `invalidateSize()` safety call so a hiccup degrades
  gracefully instead of blanking.
- **Population estimate.** Defaults to a coarse area × average-density placeholder.
  A real **US Census** county-area-weighted source is available opt-in
  (`WARP.useCensusPopulation()`), but it treats county population as uniform, so it's
  still an estimate (not a per-person count). A finer gridded source (WorldPop/GPW)
  could replace it via `setPopulationSource()`.
- **NHC tropical cyclones need a proxy (provided).** `CurrentStorms.json` is CORS-blocked
  in the browser; a deployable Cloudflare Worker proxy is included in [`proxy/`](proxy/).
  Deploy it and enable via `WARP.setNhcProxy(url)`. Forecast tracks remain approximate
  (motion-derived), since NHC's official cone is KMZ-only (also non-CORS).
- **Facilities depend on OpenStreetMap coverage**, which varies by region and is not
  exhaustive; an authoritative source (e.g. HIFLD) can replace it via `setFacilitiesSource()`.
- **Some UI features are placeholders** (3D viewer, "AI Summary", report export).
