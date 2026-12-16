# API and Integration Notes

## Current Client

The app has no required backend. It reads `/geojson.json` locally and uses browser Geolocation API.

## Geolocation

`navigator.geolocation.watchPosition` requires HTTPS in deployed browsers or localhost in development. Accuracy is shown to the user. Denied and unavailable states are surfaced in the interface.

## Optional GraphHopper

When credentials become available, implement GraphHopper through a server-side endpoint:

- Environment: `GRAPH_HOPPER_API_KEY`
- Profile: `foot`
- Endpoints: `GET /route?point=lat,lng&point=lat,lng&profile=foot&type=json`
- Keep the key in server environment variables only.
- Validate latitude/longitude inputs and rate-limit requests.
- Return route geometry, distance, duration, and instructions if successfully returned.

Do not add a `VITE_*` GraphHopper key.
