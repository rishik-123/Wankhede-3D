import { useMemo } from 'react'
import { project, unproject } from '../geo'
import type { Destination } from '../types'

export const STADIUM_CENTER: [number, number] = [5, 39] // local [x, z] meters

export interface StadiumSector {
  id: string
  name: string
  gate?: string
  stand: string
  levels: string
  /** Angle in degrees around stadium center: 0 = East, 90 = North (+Z), 180 = West, -90 = South (-Z) */
  angleDeg: number
  radius: number
  height: number
  detail: string
}

// Clockwise / angular layout matching the Wankhede Stadium seating map
export const STADIUM_SECTORS: StadiumSector[] = [
  {
    id: 'stand-north-gate5',
    name: 'North Stand (Gate 5)',
    gate: 'Gate 5',
    stand: 'North Stand',
    levels: 'L1: A–D · L2: Corp Boxes · L3: I–N, Press Box',
    angleDeg: 90,
    radius: 68,
    height: 22,
    detail: 'Gate 5 · North Stand · Press Box & Corporate Boxes',
  },
  {
    id: 'stand-rohit-gate6',
    name: 'Rohit Sharma Stand / Divecha Pavilion (Gate 6)',
    gate: 'Gate 6',
    stand: 'Rohit Sharma Stand',
    levels: 'L1: O–R · L2: Corp Boxes · L3: O–R',
    angleDeg: 45,
    radius: 68,
    height: 22,
    detail: 'Gate 6 · Vithoba Divecha Pavilion · Rohit Sharma Stand',
  },
  {
    id: 'stand-gavaskar-gate7',
    name: 'Sunil Gavaskar Stand (Gate 7)',
    gate: 'Gate 7',
    stand: 'Sunil Gavaskar Stand',
    levels: 'L1: A–H · L2: Corp Boxes · L3: I–P',
    angleDeg: 0,
    radius: 66,
    height: 22,
    detail: 'Gate 7 · Sunil Gavaskar Stand (East)',
  },
  {
    id: 'stand-vengsarkar-se',
    name: 'Dilip Vengsarkar Stand (South-East)',
    gate: 'South-East',
    stand: 'Dilip Vengsarkar Stand',
    levels: 'L1: Q, R, T · L2: Corp Boxes · L3: Q–T',
    angleDeg: -45,
    radius: 66,
    height: 22,
    detail: 'South-East · Dilip Vengsarkar Stand',
  },
  {
    id: 'stand-mca-gate1',
    name: 'MCA Pavilion / Grand Stand (Gate 1)',
    gate: 'Gate 1',
    stand: 'MCA Pavilion · Grand Stand',
    levels: 'L1 · L2 Sharad Pawar · L3 · L4 Ajit Wadekar · L5 Suites',
    angleDeg: -90,
    radius: 72,
    height: 24,
    detail: 'Gate 1 · MCA Pavilion, President Box, Dressing Rooms & Club House',
  },
  {
    id: 'stand-garware-gate2',
    name: 'Garware Pavilion (Gate 2)',
    gate: 'Gate 2',
    stand: 'Garware Pavilion',
    levels: 'L1: A–D · L2: Corp Boxes · Garware Club House',
    angleDeg: -135,
    radius: 68,
    height: 22,
    detail: 'Gate 2 · Garware Pavilion & Garware Club House',
  },
  {
    id: 'stand-tendulkar-gate4',
    name: 'Sachin Tendulkar Stand (Gate 4)',
    gate: 'Gate 4',
    stand: 'Sachin Tendulkar Stand',
    levels: 'L1: A–H · L2: Corp Boxes · L3: I–P',
    angleDeg: 180,
    radius: 66,
    height: 22,
    detail: 'Gate 4 · Sachin Tendulkar Stand (West / Marine Drive)',
  },
  {
    id: 'stand-merchant-gate3',
    name: 'Vijay Merchant Pavilion (Gate 3)',
    gate: 'Gate 3',
    stand: 'Vijay Merchant Pavilion',
    levels: 'L1: Q–T · L2: Corp Boxes · L3: Q–T',
    angleDeg: 135,
    radius: 68,
    height: 22,
    detail: 'Gate 3 · Vijay Merchant Pavilion (North-West)',
  },
  {
    id: 'end-tata',
    name: 'Tata End',
    stand: 'Tata End',
    levels: 'North Bowling End',
    angleDeg: 90,
    radius: 26,
    height: 4,
    detail: 'Tata End · North End of Wankhede Pitch',
  },
  {
    id: 'end-garware',
    name: 'Garware Pavilion End',
    stand: 'Garware Pavilion End',
    levels: 'South Bowling End',
    angleDeg: -90,
    radius: 26,
    height: 4,
    detail: 'Garware Pavilion End · South End of Wankhede Pitch',
  },
]

export function sectorXZ(sector: StadiumSector): [number, number] {
  const rad = (sector.angleDeg * Math.PI) / 180
  return [
    STADIUM_CENTER[0] + Math.cos(rad) * sector.radius,
    STADIUM_CENTER[1] + Math.sin(rad) * sector.radius,
  ]
}

export function getStadiumDestinations(): Destination[] {
  return STADIUM_SECTORS.map(sec => {
    const [x, z] = sectorXZ(sec)
    const [lon, lat] = unproject(x, z)
    return {
      id: sec.id,
      name: sec.name,
      kind: sec.gate ? 'gate' : 'landmark',
      lon,
      lat,
      detail: sec.detail,
      zone: 'Wankhede Stadium',
      description: `${sec.name} — ${sec.levels}`,
      height: sec.height,
    }
  })
}

/**
 * Returns the walkable ground / tiered seating row height (in meters) at local [x, z].
 * Allows walking or jumping onto any row inside Wankhede Stadium and moving around it.
 */
export function getStadiumFloorHeight(x: number, z: number): number {
  const dx = x - STADIUM_CENTER[0]
  const dz = z - STADIUM_CENTER[1]
  // Slightly elliptical bowl matching Wankhede's aspect ratio
  const r = Math.hypot(dx / 0.96, dz / 1.18)
  if (r <= 34) return 0 // Outfield & pitch
  if (r <= 50) {
    // Level 1 (8 stepped rows)
    const row = Math.floor((r - 34) / 2.0)
    return 1.0 + row * 0.75
  }
  if (r <= 62) {
    // Level 2 / Corporate Boxes (5 stepped rows)
    const row = Math.floor((r - 50) / 2.4)
    return 7.5 + row * 0.85
  }
  if (r <= 74) {
    // Level 3 (6 stepped rows)
    const row = Math.floor((r - 62) / 2.0)
    return 12.2 + row * 0.9
  }
  if (r <= 82) {
    // Level 4 / Upper Suites (3 stepped rows)
    const row = Math.floor((r - 74) / 2.6)
    return 18.0 + row * 0.85
  }
  return 0 // Outside stadium bowl
}

export interface StadiumLocationInfo {
  inside: boolean
  stand: string
  gate?: string
  level: string
  row: number
}

export function describeStadiumPosition(lon: number, lat: number): StadiumLocationInfo | null {
  const [x, z] = project(lon, lat)
  const dx = x - STADIUM_CENTER[0]
  const dz = z - STADIUM_CENTER[1]
  const r = Math.hypot(dx / 0.96, dz / 1.18)
  if (r > 88) return null

  if (r <= 34) {
    return {
      inside: true,
      stand: dz >= 0 ? 'Tata End (Outfield)' : 'Garware Pavilion End (Outfield)',
      level: 'Ground / Pitch',
      row: 0,
    }
  }

  const deg = (Math.atan2(dz, dx) * 180) / Math.PI
  const mainStands = STADIUM_SECTORS.filter(s => s.gate)
  let nearest = mainStands[0]
  let bestDiff = 360
  for (const s of mainStands) {
    const diff = Math.abs(((deg - s.angleDeg + 540) % 360) - 180)
    if (diff < bestDiff) {
      bestDiff = diff
      nearest = s
    }
  }

  let level = 'Level 1'
  let row = 1
  if (r <= 50) {
    level = 'Level 1'
    row = Math.max(1, Math.floor((r - 34) / 2.0) + 1)
  } else if (r <= 62) {
    level = 'Level 2 (Corporate Boxes)'
    row = Math.max(1, Math.floor((r - 50) / 2.4) + 1)
  } else if (r <= 74) {
    level = 'Level 3'
    row = Math.max(1, Math.floor((r - 62) / 2.0) + 1)
  } else {
    level = 'Level 4 / Suites'
    row = Math.max(1, Math.floor((r - 74) / 2.6) + 1)
  }

  return {
    inside: true,
    stand: nearest.stand,
    gate: nearest.gate,
    level,
    row,
  }
}

export function useStadiumStandLabels() {
  return useMemo(
    () =>
      STADIUM_SECTORS.map(sec => {
        const [x, z] = sectorXZ(sec)
        return { ...sec, position: [x, sec.height + 2.5, z] as [number, number, number] }
      }),
    [],
  )
}
