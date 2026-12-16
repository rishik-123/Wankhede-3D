# Wankhede Stadium 3D Digital Twin

An interactive React/Three.js digital-twin experience for Wankhede Stadium, based on the supplied OpenStreetMap GeoJSON and reference images.

## Run locally

```powershell
npm install
npm run dev
```

Open `http://localhost:5173`. Geolocation testing is reliable on localhost or HTTPS.

## Production build

```powershell
npm run build
npm run preview
```

## Included

- Geographically projected stadium and nearby OSM buildings
- Roads, paths, landmarks, and public-transport search results
- Stadium recognisable oval exterior, tiers, field, and roof canopy
- Aerial orbit controls with zoom, pan, rotate, tilt, and reset
- Street Walk keyboard controls
- Location search and destination highlighting
- Browser GPS location updates and accuracy status
- Local A* pedestrian routing that reports disconnected networks instead of drawing a fake straight route
- Reference-based Wankhede stadium GLB, generated from the supplied Blender source
- Responsive desktop/mobile interface
- Optional GraphHopper integration documentation

## Documentation

- [Data inventory](docs/DATA_SOURCES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API and integrations](docs/API.md)
- [Testing](docs/TESTING.md)
- [Performance](docs/PERFORMANCE.md)

## Rebuild local assets

Regenerate the cropped map extract after changing the original GeoJSON:

```powershell
python tools\prepare_wankhede_data.py
```

With Blender installed, regenerate the Wankhede stadium GLB:

```powershell
blender --background --python tools\wankhede_interior_generator.py
```

## Current limitations

- Detailed interior, exact seating, and verified gate geometry are not included.
- Building heights are estimates unless explicitly tagged.
- Local routing is based on OSM road/footway geometry and is not a complete pedestrian or transit network.
- GraphHopper is prepared but requires server-side credentials and implementation.
- AR camera navigation is documented as a foundation only until tested on supported real mobile hardware.
"# wankhede-stadium-3d-digital-twin" 
