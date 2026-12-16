# Architecture

The app is a React/Vite/TypeScript client with React Three Fiber and Three.js. It follows the generic rendering architecture used in the read-only `3DMAP` reference: OSM-derived data, chunk-conscious procedural building geometry, road/footpath ribbons, camera modes, route search, and an SVG minimap. No Saifee Park coordinates, buildings, map data, branding, or GLB assets are used. Map geometry is projected from WGS84 coordinates into a local east/north metre frame centered on Wankhede Stadium.

## Layers

- `Stadium`: the supplied Blender script creates a GLB with the oval field, tiered stands, seats, gates, roof trusses, facade and floodlight masts.
- `Buildings`: merged OSM footprint extrusions with instanced windows, floor bands, balconies and rooftop details; tagged height/levels are used when present and fallback levels are estimates.
- `Roads`: OSM highway, footway, pedestrian, path, rail and crossing context rendered as surface ribbons.
- `Navigation`: browser GPS, station-origin selection, connected local OSM routing, selected-place labels and an SVG minimap.
- `Future interior`: not included in this release. The scene and destination data are structured for later stand/gate/facility modules.

## Controls

Aerial mode uses damped OrbitControls for rotate, pan, zoom, and tilt. Street mode uses PointerLockControls for mouse look plus WASD/arrow-key movement and building-footprint collision checks.

## Routing

The local route engine derives a graph from mapped public road and pedestrian LineStrings, snaps both endpoints to nearby segments, and uses A* shortest-path search. It returns no route when the supplied lines are disconnected or snapping fails; it does not fabricate a straight-line route. This is not a complete transit or certified accessibility network.

GraphHopper is not currently invoked. Its future integration should be server-side; no routing key is embedded in the client.
