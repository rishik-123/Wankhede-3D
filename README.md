# Wankhede Stadium 3D Digital Twin

An interactive 3D digital-twin and commuter walking-navigation web app (PWA) for **Wankhede Stadium, Marine Lines, Mumbai**, built with React 19, TypeScript, Three.js (`@react-three/fiber` / `@react-three/drei`), Vite, and the GraphHopper Walking API.

---

## Features

- **3D Stadium & Urban Surroundings**
  - Custom `wankhede_stadium.glb` 3D model with plaza apron and stadium floodlight glow.
  - Procedural OpenStreetMap (`public/data/wankhede_osm.geojson`) buildings with 5 architectural facade styles (commercial, heritage, civic, residential, urban) and rooftop water-tank instances.
  - Textured asphalt roads, sidewalks, lane markings, railway tracks, parks, and instanced trees.
  - **ArcGIS World Imagery Satellite Ground** (`SatelliteSurround`) filling the surrounding area with cached zoom-16 tiles.
- **Search, Building Labels & Transit Stations**
  - Clickable 3D labels (`DomLabel`) for Wankhede Stadium, **Churchgate Metro Station (Aqua Line 3)**, Churchgate Railway Station, Marine Lines, Mumbai CSMT, landmarks, and nearby named buildings.
  - Instant search with category filters (`All`, `Stations`, `Buildings`, `Landmarks`), Popular Searches, and an interactive Place Info Card (`Walk Here`, `Navigate Here`, `Start AR Nav Here`).
- **GraphHopper Walking Navigation + Local Fallback**
  - Server-proxied GraphHopper foot-routing via `/api/navigation/route` (Vercel serverless function in `api/navigation/route.js` + Vite dev/preview middleware in `vite.config.ts`) with turn-by-turn steps and exact distance.
  - Automatic offline fallback to the local OSM pedestrian A* router (`src/routing.ts`).
  - Raised 3D cyan-blue GPS route ribbon (`RouteRibbon`) with `START` and `DESTINATION` pins, automatic camera framing, and live route overlay on the **Minimap**.
- **Camera Modes & Controls**
  - **Aerial 3D**: Orbit (left-drag), Pan (right-drag), Zoom (scroll / `+` `−` buttons), live rotating Compass, and Reset view.
  - **Street Walk (First-Person)**: `W A S D` / Arrow keys to walk, `Shift` to sprint, `Space` to jump, mouse look, building collision detection, a live **Street Walk GPS HUD** (`StreetRouteHud`), and **Mobile Touch Controls** (virtual joystick + drag-to-look pad).
  - **AR Nav**: Live rear-camera HUD (`CameraNavigation`) with GPS tracking, compass-rotated turn arrows, progress bar, and off-route rerouting.
- **Installable PWA & Mobile Optimized**
  - Web app manifest (`public/manifest.webmanifest`), vector icon (`public/icon.svg`), and service worker (`public/sw.js`) for asset and tile caching.
  - Code-split Three.js vendor chunk (`vendor-three`) via `vite.config.ts`.

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and set your GraphHopper API key (never expose it in `VITE_*` variables):
```env
GRAPHHOPPER_API_KEY=your_graphhopper_api_key_here
GRAPH_HOPPER_BASE_URL=https://graphhopper.com/api/1
```

### 3. Run locally
```bash
npm run dev
```
Open `http://localhost:5173`. Geolocation and camera APIs work on `localhost` or HTTPS.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with `/api/navigation/route` proxy |
| `npm run build` | Type-check (`tsc -b`) and build production bundle into `dist/` |
| `npm run preview` | Preview production build locally with GraphHopper middleware |
| `npm test` | Run unit tests (`tests/geojson.test.mjs`, `tests/routing.test.mjs`) |

---

## Project Structure

```text
3DWANKHEDE/
├── api/navigation/route.js          # Vercel serverless GraphHopper walking route proxy
├── public/
│   ├── data/wankhede_osm.geojson    # Cropped OSM GeoJSON around Wankhede Stadium
│   ├── models/wankhede_stadium.glb  # Wankhede Stadium 3D model
│   ├── icon.svg                     # App / PWA icon
│   ├── manifest.webmanifest         # PWA manifest
│   └── sw.js                        # Service worker for offline & tile caching
├── src/
│   ├── components/
│   │   ├── CameraNavigation.tsx     # AR Navigation setup & live rear-camera GPS HUD
│   │   ├── MobileStreetWalkControls.tsx # Touch joystick & look pad for Street Walk
│   │   ├── Neighborhood.tsx         # Buildings, roads, trees, labels, route ribbon, StreetMovement
│   │   ├── SatelliteSurround.tsx    # ArcGIS World Imagery ground tiles
│   │   └── TwinScene.tsx            # R3F Canvas, lighting, stadium model, CameraRig
│   ├── App.tsx                      # Main UI, search, directions, minimap, layers, AR/Street HUD
│   ├── geo.ts                       # WGS84 projection, destination & station extraction
│   ├── navigation.ts                # Route progress matching & next-turn calculation
│   ├── routing.ts                   # GraphHopper client & local A* pedestrian router
│   ├── styles.css                   # Glassmorphic UI & HUD styles
│   └── types.ts                     # Shared TypeScript types
├── tests/                           # GeoJSON & routing unit tests
├── tools/                           # Data preparation & Blender generation scripts
└── vite.config.ts                   # Vite build config, code-splitting & GraphHopper dev proxy
```

---

## Deployment (Vercel)

1. Push the repository to GitHub and import it in Vercel.
2. Add `GRAPHHOPPER_API_KEY` in **Project Settings → Environment Variables**.
3. Deploy — `/api/navigation/route` automatically serves GraphHopper walking routes over HTTPS (required for mobile GPS & AR Nav).

---

## Additional Docs

- [Data inventory](docs/DATA_SOURCES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API and integrations](docs/API.md)
- [Testing](docs/TESTING.md)
- [Performance](docs/PERFORMANCE.md)
