import { getStadiumDestinations } from './components/WankhedeStadiumInterior'
import type { Destination, DestinationKind } from './types'

export const STADIUM = { lon: 72.82573105, lat: 18.9385473 }
export const ORIGIN = STADIUM
const METERS_PER_LATITUDE = 111320
const METERS_PER_LONGITUDE = 111320 * Math.cos((STADIUM.lat * Math.PI) / 180)

export function project(lon: number, lat: number): [number, number] {
  return [
    (lon - ORIGIN.lon) * METERS_PER_LONGITUDE,
    (lat - ORIGIN.lat) * METERS_PER_LATITUDE,
  ]
}

export function unproject(x: number, z: number): [number, number] {
  return [
    ORIGIN.lon + x / METERS_PER_LONGITUDE,
    ORIGIN.lat + z / METERS_PER_LATITUDE,
  ]
}

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b[1] - a[1])
  const dLon = toRad(b[0] - a[0])
  const lat1 = toRad(a[1])
  const lat2 = toRad(b[1])
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

export function distanceMeters(a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  return Math.hypot(dx, dy)
}

export function geometryPoints(feature: any): number[][] {
  const g = feature?.geometry
  if (!g) return []
  if (g.type === 'Point') return [g.coordinates]
  if (g.type === 'LineString' || g.type === 'MultiPoint') return g.coordinates
  if (g.type === 'Polygon') return g.coordinates.flat()
  if (g.type === 'MultiLineString') return g.coordinates.flat()
  if (g.type === 'MultiPolygon') return g.coordinates.flat(2)
  return []
}

export function isNearStadium(feature: any, radiusMeters = 1600) {
  const points = geometryPoints(feature)
  return points.some(([lon, lat]) => {
    const [x, z] = project(lon, lat)
    return Math.hypot(x, z) <= radiusMeters
  })
}

function getFeatureCenter(feature: any): [number, number] | null {
  const type = feature?.geometry?.type
  let coordinates: number[][] = []
  if (type === 'Point') coordinates = [feature.geometry.coordinates]
  else if (type === 'LineString') coordinates = feature.geometry.coordinates
  else if (type === 'Polygon') coordinates = feature.geometry.coordinates[0] ?? []
  else if (type === 'MultiPolygon') coordinates = feature.geometry.coordinates[0]?.[0] ?? []
  if (!coordinates.length) return null
  const lon = coordinates.reduce((sum, p) => sum + p[0], 0) / coordinates.length
  const lat = coordinates.reduce((sum, p) => sum + p[1], 0) / coordinates.length
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  return [lon, lat]
}

function classifyDestination(p: any): { kind: DestinationKind; detail: string; zone: string } | null {
  const name = String(p.name ?? '').trim()
  if (!name) return null
  const lower = name.toLowerCase()

  if (
    p.railway === 'station' ||
    p.railway === 'subway_entrance' ||
    p.station ||
    p.public_transport === 'station' ||
    p.amenity === 'bus_station' ||
    /railway station|metro station|churchgate|marine lines|mumbai csmt/i.test(lower)
  ) {
    return {
      kind: 'station',
      detail: p.railway === 'station' || p.public_transport === 'station' ? 'Railway / Metro Station' : 'Transit Stop',
      zone: 'Transit',
    }
  }

  if (
    p.tourism ||
    p.amenity === 'hospital' ||
    p.amenity === 'theatre' ||
    p.amenity === 'townhall' ||
    p.amenity === 'place_of_worship' ||
    p.leisure === 'park' ||
    p.leisure === 'stadium' ||
    p.leisure === 'pitch' ||
    /gymkhana|garden|maidan|theatre|stadium|synagogue|hospital/i.test(lower)
  ) {
    const label = p.amenity || p.tourism || p.leisure || 'Landmark'
    return {
      kind: 'landmark',
      detail: String(label).replace(/_/g, ' '),
      zone: 'Marine Lines / Fort',
    }
  }

  if (p.building && !['stadium', 'roof', 'yes'].includes(String(p.building))) {
    return {
      kind: 'building',
      detail: `${String(p.building).replace(/_/g, ' ')} building`,
      zone: 'Churchgate / Marine Lines',
    }
  }

  if (p.building || p.office) {
    return {
      kind: 'building',
      detail: p.office ? `${String(p.office).replace(/_/g, ' ')} office` : 'Building',
      zone: 'Churchgate / Marine Lines',
    }
  }

  return null
}

export function getDestinations(features: any[]): Destination[] {
  const stadium: Destination = {
    id: 'wankhede',
    name: 'Wankhede Stadium',
    kind: 'stadium',
    lon: STADIUM.lon,
    lat: STADIUM.lat,
    detail: 'Cricket stadium · Marine Lines, Mumbai',
    zone: 'D Road, Churchgate',
    description: 'Iconic international cricket stadium on Marine Drive in South Mumbai, home to Mumbai Indians and MCA.',
    height: 45,
  }

  const churchgateMetro: Destination = {
    id: 'churchgate-metro',
    name: 'Churchgate Metro Station (Aqua Line 3)',
    kind: 'station',
    lon: 72.82755,
    lat: 18.93555,
    detail: 'Mumbai Metro Line 3 · Closest Metro to Wankhede',
    zone: 'Maharshi Karve Rd, Churchgate',
    description: 'Nearest underground Mumbai Metro Aqua Line 3 station to Wankhede Stadium (~450 m walk via D Road / E Road).',
    height: 10,
  }

  const extracted: Destination[] = [churchgateMetro]
  const seenNames = new Set<string>(['wankhede stadium', 'churchgate metro station (aqua line 3)'])

  for (const f of features) {
    const p = f.properties
    if (!p?.name) continue
    const name = String(p.name).trim()
    const key = name.toLowerCase()
    if (seenNames.has(key)) continue

    const info = classifyDestination(p)
    if (!info) continue

    const center = getFeatureCenter(f)
    if (!center) continue
    const [x, z] = project(center[0], center[1])
    const dist = Math.hypot(x, z)
    if (dist > 1050 && info.kind !== 'station') continue

    seenNames.add(key)
    const levels = Number.parseFloat(String(p['building:levels'] ?? ''))
    const rawHeight = Number.parseFloat(String(p.height ?? ''))
    const height = Number.isFinite(rawHeight)
      ? rawHeight
      : Number.isFinite(levels)
        ? levels * 3.2
        : 14

    extracted.push({
      id: String(f.id ?? `dest-${extracted.length}`),
      name,
      kind: info.kind,
      lon: center[0],
      lat: center[1],
      detail: info.detail,
      zone: info.zone,
      description: `${name} (${info.detail}) located near Wankhede Stadium in South Mumbai.`,
      height: Math.max(4, Math.min(115, height)),
    })
  }

  // Sort stations first, then landmarks, then buildings by proximity to stadium
  extracted.sort((a, b) => {
    const rank = (k: DestinationKind) => (k === 'station' ? 0 : k === 'landmark' ? 1 : 2)
    const diff = rank(a.kind) - rank(b.kind)
    if (diff !== 0) return diff
    const da = Math.hypot(...project(a.lon, a.lat))
    const db = Math.hypot(...project(b.lon, b.lat))
    return da - db
  })

  return [stadium, ...getStadiumDestinations(), ...extracted]
}
