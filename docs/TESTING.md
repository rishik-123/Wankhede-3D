# Testing Report

## Automated

- Run `npm test` for FeatureCollection, stadium feature, and coordinate sanity checks.
- Run `npm run build` for TypeScript and Vite production compilation.
- The final reference-style rendering changes still need a clean build and browser pass.

## Manual Verification Still Required

- Aerial and close-up screenshots
- Street Walk desktop keyboard movement
- Touch controls on a mobile GPU
- Browser GPS permission and moving-location updates
- Real-device orientation and camera permission for AR
- GraphHopper credentials if configured
- Route connectivity on real station-to-stadium paths after the changed OSM graph builder is built

No fake GPS or fabricated route response is used as verification.
