export type ViewMode = 'aerial' | 'street'

export type DestinationKind = 'stadium' | 'station' | 'building' | 'landmark' | 'gate'

export type Destination = {
  id: string
  name: string
  kind: DestinationKind
  lon: number
  lat: number
  detail?: string
  zone?: string
  description?: string
  height?: number
}

export type GpsFix = {
  lat: number
  lon: number
  accuracy: number
}

export type RouteStep = {
  instruction: string
  streetName?: string
  distanceMeters: number
}

export type RouteResult = {
  points: [number, number][]
  distance: number
  durationMs?: number
  steps: RouteStep[]
  source: 'graphhopper' | 'local'
}

export type LayersState = {
  buildings: boolean
  roads: boolean
  green: boolean
  satellite: boolean
  labels: boolean
  routes: boolean
}
