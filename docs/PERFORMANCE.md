# Performance Report

Measured on the current working tree:

- Generated Wankhede stadium GLB: about 14.5 MB
- Focused local GeoJSON: about 1.81 MB (5,011 clipped features)
- Original OSM export retained separately: about 4.95 MB
- Current production JavaScript/CSS bundle and runtime scene FPS: not re-measured after the latest visual rewrite

Not measured in this environment:

- Real browser FPS
- Device memory
- Initial Time to Interactive
- GeoJSON network timing
- Real mobile GPU behaviour

The renderer uses a DPR limit, a geographically cropped data extract, merged building bodies, instanced facade/tree details, and aggregated road surfaces. Build/browser measurement is still needed before claiming FPS, load-time, or memory targets.
