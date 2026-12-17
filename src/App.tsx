import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CameraNavigation, CameraNavigationSetup, type PhoneStartPosition } from './components/CameraNavigation'
import { MobileStreetWalkControls } from './components/MobileStreetWalkControls'
import TwinScene from './components/TwinScene'
import { describeStadiumPosition, type StadiumLocationInfo } from './components/WankhedeStadiumInterior'
import { getDestinations, haversineMeters, project, STADIUM, unproject } from './geo'
import { getNextRouteTurn, matchRouteProgress } from './navigation'
import { buildLocalRoute, buildStepsFromPoints, requestWalkingRoute } from './routing'
import type { Destination, GpsFix, LayersState, RouteResult, ViewMode } from './types'

const WALKABLE = new Set([
  'footway', 'pedestrian', 'path', 'steps', 'living_street', 'residential',
  'service', 'unclassified', 'tertiary', 'secondary', 'primary',
])

const POPULAR_NAMES = [
  'Wankhede Stadium',
  'Churchgate Metro Station (Aqua Line 3)',
  'Churchgate',
  'Marine Lines',
  'Mumbai CSMT',
  "St.Xavier's College",
]

function Icon({ name, className = 'icon' }: { name: string; className?: string }) {
  const props = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className }
  switch (name) {
    case 'search': return <svg {...props}><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
    case 'route': return <svg {...props}><circle cx="6" cy="19" r="3" /><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" /><circle cx="18" cy="5" r="3" /></svg>
    case 'globe': return <svg {...props}><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" /></svg>
    case 'walk': return <svg {...props}><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" /><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" /></svg>
    case 'gps': return <svg {...props}><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
    case 'layers': return <svg {...props}><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" /></svg>
    case 'help': return <svg {...props}><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg>
    case 'camera': return <svg {...props}><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3" /></svg>
    case 'compass': return <svg {...props}><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" fill="currentColor" stroke="none" /></svg>
    case 'plus': return <svg {...props}><path d="M5 12h14" /><path d="M12 5v14" /></svg>
    case 'minus': return <svg {...props}><path d="M5 12h14" /></svg>
    case 'reset': return <svg {...props}><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>
    case 'expand': return <svg {...props}><path d="m15 3 6 6" /><path d="m9 21-6-6" /><path d="M21 3h-6" /><path d="M21 3v6" /><path d="M3 21h6" /><path d="M3 21v-6" /></svg>
    case 'map': return <svg {...props}><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" x2="9" y1="3" y2="18" /><line x1="15" x2="15" y1="6" y2="21" /></svg>
    case 'pin': return <svg {...props}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>
    case 'x': return <svg {...props}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
    case 'arrow': return <svg {...props}><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
    default: return null
  }
}

const Minimap = memo(function Minimap({
  features,
  destinations,
  route,
  gps,
  selectedId,
  visible,
  expanded,
  toggleVisible,
  toggleExpanded,
  select,
}: {
  features: any[]
  destinations: Destination[]
  route: RouteResult | null
  gps: GpsFix | null
  selectedId: string | null
  visible: boolean
  expanded: boolean
  toggleVisible: () => void
  toggleExpanded: () => void
  select: (destination: Destination) => void
}) {
  const [cam, setCam] = useState<{ lon: number; lat: number; heading: number }>({
    lon: STADIUM.lon,
    lat: STADIUM.lat,
    heading: 0,
  })
  useEffect(() => {
    const onCam = (e: Event) => {
      const d = (e as CustomEvent<{ lon: number; lat: number; heading: number }>).detail
      if (d) setCam(d)
    }
    window.addEventListener('twin-camera', onCam)
    return () => window.removeEventListener('twin-camera', onCam)
  }, [])
  const width = expanded ? 320 : 196
  const height = expanded ? 260 : 158
  const bounds = { minX: -1450, maxX: 1450, minZ: -1450, maxZ: 1450 }
  const screenPoint = useCallback(
    (lon: number, lat: number): [number, number] => {
      const [x, z] = project(lon, lat)
      return [
        ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * width,
        ((z - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * height,
      ]
    },
    [width, height],
  )

  const roadLines = useMemo(
    () =>
      features
        .filter(feature => feature.properties?.highway)
        .flatMap(feature =>
          feature.geometry?.type === 'LineString'
            ? [feature.geometry.coordinates]
            : feature.geometry?.type === 'MultiLineString'
              ? feature.geometry.coordinates
              : [],
        )
        .slice(0, 900),
    [features],
  )

  const mapDots = useMemo(
    () =>
      destinations
        .filter(item => item.kind === 'station' || item.kind === 'stadium' || item.kind === 'landmark')
        .slice(0, 26),
    [destinations],
  )

  if (!visible) {
    return (
      <button className="minimap-show" onClick={toggleVisible} title="Show Minimap (M)">
        <Icon name="map" className="icon-sm sky" />
        <span>Minimap (M)</span>
      </button>
    )
  }

  const routePath = route?.points
    .map(([lon, lat], index) => {
      const [x, y] = screenPoint(lon, lat)
      return `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  const player = gps ? screenPoint(gps.lon, gps.lat) : screenPoint(cam.lon, cam.lat)

  return (
    <div className={`minimap ${expanded ? 'expanded' : ''}`}>
      <div className="minimap-head">
        <span>MARINE LINES · WANKHEDE</span>
        <button onClick={toggleExpanded} title={expanded ? 'Collapse Minimap' : 'Expand Minimap'}>
          {expanded ? '−' : '↗'}
        </button>
        <button onClick={toggleVisible} title="Hide Minimap (M)">Hide</button>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`}>
        <rect width={width} height={height} fill="#020617" />
        {roadLines.map((line, index) => (
          <path
            key={index}
            d={line
              .map(([lon, lat]: number[], pointIndex: number) => {
                const [x, y] = screenPoint(lon, lat)
                return `${pointIndex ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
              })
              .join(' ')}
            fill="none"
            stroke="#475569"
            strokeWidth="1.1"
          />
        ))}
        {routePath && (
          <path d={routePath} fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
        )}
        {mapDots.map(destination => {
          const [x, y] = screenPoint(destination.lon, destination.lat)
          const isSelected = selectedId === destination.id
          const fill =
            destination.kind === 'stadium'
              ? '#fbbf24'
              : destination.kind === 'station'
                ? '#38bdf8'
                : '#f472b6'
          return (
            <g key={destination.id} onClick={() => select(destination)} className="map-dot">
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 5.2 : destination.kind === 'stadium' ? 4.5 : 3}
                fill={fill}
                stroke={isSelected ? '#ffffff' : '#020617'}
                strokeWidth={isSelected ? 1.8 : 1.3}
              />
              {expanded && <text x={x + 5} y={y - 4}>{destination.name}</text>}
            </g>
          )
        })}
        {player && (
          <g transform={`translate(${player[0]}, ${player[1]}) rotate(${cam.heading})`}>
            <polygon points="0,-9 5,4 0,1 -5,4" fill={gps ? '#22c55e' : '#38bdf8'} opacity="0.9" />
            <circle r="3.5" fill={gps ? '#22c55e' : '#38bdf8'} stroke="#ffffff" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  )
})

function CompassButton({ onReset }: { onReset: () => void }) {
  const [heading, setHeading] = useState(0)
  useEffect(() => {
    const onCam = (e: Event) => {
      const d = (e as CustomEvent<{ heading: number }>).detail
      if (d) setHeading(d.heading)
    }
    window.addEventListener('twin-camera', onCam)
    return () => window.removeEventListener('twin-camera', onCam)
  }, [])
  return (
    <button
      type="button"
      className="compass-btn"
      onClick={onReset}
      title="Compass (Click to Reset North & Overview)"
    >
      <span style={{ transform: `rotate(${-heading}deg)`, display: 'flex' }}>
        <Icon name="compass" className="icon-md rose" />
      </span>
    </button>
  )
}

function StreetRouteHud({ route, destinationName }: { route: RouteResult; destinationName: string }) {
  const [pos, setPos] = useState<[number, number]>(() => project(STADIUM.lon, STADIUM.lat))
  useEffect(() => {
    const onCam = (e: Event) => {
      const d = (e as CustomEvent<{ lon: number; lat: number }>).detail
      if (d) setPos(project(d.lon, d.lat))
    }
    window.addEventListener('twin-camera', onCam)
    return () => window.removeEventListener('twin-camera', onCam)
  }, [])

  const xzPoints = useMemo(() => route.points.map(([lon, lat]) => project(lon, lat)), [route])
  const match = useMemo(() => matchRouteProgress(pos, xzPoints), [pos, xzPoints])
  const nextTurn = useMemo(() => (match ? getNextRouteTurn(xzPoints, match) : null), [xzPoints, match])
  const remaining = match ? Math.round(match.remainingMeters) : Math.round(route.distance)

  return (
    <div className="street-nav-hud">
      <div className="street-nav-badge">GPS</div>
      <div className="street-nav-info">
        <strong>{nextTurn?.instruction ?? 'Follow blue route'}</strong>
        <small>
          To {destinationName} · {remaining >= 1000 ? `${(remaining / 1000).toFixed(2)} km` : `${remaining} m`} left
        </small>
      </div>
    </div>
  )
}

function StadiumInsideHud() {
  const [info, setInfo] = useState<StadiumLocationInfo | null>(null)
  useEffect(() => {
    const onCam = (e: Event) => {
      const d = (e as CustomEvent<{ lon: number; lat: number }>).detail
      if (d) setInfo(describeStadiumPosition(d.lon, d.lat))
    }
    window.addEventListener('twin-camera', onCam)
    return () => window.removeEventListener('twin-camera', onCam)
  }, [])
  if (!info) return null
  return (
    <div className="stadium-inside-hud">
      <div className="stadium-hud-badge">{info.gate ?? 'STADIUM'}</div>
      <div>
        <strong>{info.stand}</strong>
        <small>
          {info.level}
          {info.row > 0 ? ` · Row ${info.row}` : ''} · Space to jump rows · A/D to walk along row
        </small>
      </div>
    </div>
  )
}

export default function App() {
  const [geojson, setGeojson] = useState<any>(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<ViewMode>('aerial')
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'station' | 'building' | 'landmark'>('all')
  const [searchFocused, setSearchFocused] = useState(false)
  const [selected, setSelected] = useState<Destination | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [directionsOpen, setDirectionsOpen] = useState(false)
  const [routeOriginId, setRouteOriginId] = useState('current-position')
  const [routeDestId, setRouteDestId] = useState('wankhede')
  const [gps, setGps] = useState<GpsFix | null>(null)
  const [gpsStatus, setGpsStatus] = useState('Location not enabled')
  const [route, setRoute] = useState<RouteResult | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const [layersOpen, setLayersOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [arSetupOpen, setArSetupOpen] = useState(false)
  const [arSession, setArSession] = useState<{
    destination: Destination
    start: PhoneStartPosition
    stream: MediaStream
  } | null>(null)
  const [minimapVisible, setMinimapVisible] = useState(true)
  const [minimapExpanded, setMinimapExpanded] = useState(false)
  const cameraPosRef = useRef<[number, number]>([STADIUM.lon, STADIUM.lat])
  const [walkTarget, setWalkTarget] = useState<{ lon: number; lat: number; id: number } | null>(null)
  const [cameraAction, setCameraAction] = useState<{ kind: 'zoomIn' | 'zoomOut' | 'reset'; id: number } | null>(null)
  const [layers, setLayers] = useState<LayersState>({
    buildings: true,
    roads: true,
    green: true,
    satellite: true,
    labels: true,
    routes: true,
  })
  const watchId = useRef<number | null>(null)
  const searchCardRef = useRef<HTMLDivElement | null>(null)
  const routeAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const onCam = (e: Event) => {
      const d = (e as CustomEvent<{ lon: number; lat: number }>).detail
      if (d) cameraPosRef.current = [d.lon, d.lat]
    }
    window.addEventListener('twin-camera', onCam)
    return () => window.removeEventListener('twin-camera', onCam)
  }, [])

  useEffect(() => {
    let active = true
    fetch('/data/wankhede_osm.geojson')
      .then(response => {
        if (!response.ok) throw new Error(`Map data request failed (${response.status})`)
        return response.json()
      })
      .then(data => { if (active) setGeojson(data) })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : 'Map data could not be loaded') })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current)
  }, [])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (searchCardRef.current && !searchCardRef.current.contains(e.target as Node)) {
        setSearchFocused(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'm' || e.key === 'M') setMinimapVisible(v => !v)
      if (e.key === 'v' || e.key === 'V') setMode(m => (m === 'aerial' ? 'street' : 'aerial'))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const features = geojson?.features ?? []
  const destinations = useMemo(() => getDestinations(features), [features])

  const stations = useMemo(() => destinations.filter(d => d.kind === 'station'), [destinations])
  const landmarksList = useMemo(() => destinations.filter(d => d.kind === 'landmark'), [destinations])
  const buildingsList = useMemo(() => destinations.filter(d => d.kind === 'building'), [destinations])

  const popularDestinations = useMemo(
    () =>
      POPULAR_NAMES.map(name => destinations.find(d => d.name.toLowerCase() === name.toLowerCase())).filter(
        (d): d is Destination => Boolean(d),
      ),
    [destinations],
  )

  const filteredMatches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const pool =
      categoryFilter === 'all'
        ? destinations
        : destinations.filter(d => d.kind === categoryFilter)
    if (!needle) return pool.slice(0, 14)
    return pool
      .filter(
        item =>
          item.name.toLowerCase().includes(needle) ||
          item.detail?.toLowerCase().includes(needle) ||
          item.zone?.toLowerCase().includes(needle),
      )
      .slice(0, 18)
  }, [destinations, query, categoryFilter])

  const pickDestination = useCallback((item: Destination, openCard = true) => {
    setSelected(item)
    setQuery(item.name)
    setRouteDestId(item.id)
    setSearchFocused(false)
    setInfoOpen(openCard)
  }, [])

  const requestGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS is unavailable in this browser')
      return
    }
    setGpsStatus('Requesting location permission…')
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = navigator.geolocation.watchPosition(
      fix => {
        setGps({ lat: fix.coords.latitude, lon: fix.coords.longitude, accuracy: fix.coords.accuracy })
        setGpsStatus(`GPS active · ±${Math.round(fix.coords.accuracy)} m`)
        setRouteOriginId('gps-location')
      },
      error => {
        setGpsStatus(
          error.code === 1
            ? 'Location permission denied'
            : error.code === 3
              ? 'GPS request timed out'
              : 'Current location unavailable',
        )
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 },
    )
  }, [])

  const calculateRoute = useCallback(async (originIdOverride?: string, destIdOverride?: string) => {
    const oId = originIdOverride ?? routeOriginId
    const dId = destIdOverride ?? routeDestId
    const dest = destinations.find(d => d.id === dId) ?? destinations[0]
    if (!dest) return

    let startLonLat: [number, number] = cameraPosRef.current
    if (oId === 'gps-location' && gps) {
      startLonLat = [gps.lon, gps.lat]
    } else if (oId !== 'current-position' && oId !== 'gps-location') {
      const originDest = destinations.find(d => d.id === oId)
      if (originDest) startLonLat = [originDest.lon, originDest.lat]
    }

    routeAbortRef.current?.abort()
    const controller = new AbortController()
    routeAbortRef.current = controller

    setRouteError('')
    setRouteLoading(true)

    try {
      const straightDist = haversineMeters(startLonLat, [dest.lon, dest.lat])
      const profile: 'foot' | 'car' = straightDist > 5000 ? 'car' : 'foot'
      const gh = await requestWalkingRoute(
        { latitude: startLonLat[1], longitude: startLonLat[0] },
        { latitude: dest.lat, longitude: dest.lon },
        controller.signal,
        profile,
      )
      setRoute({
        points: gh.points,
        distance: Math.round(gh.totalDistanceMeters),
        durationMs: gh.durationMs,
        steps: gh.steps,
        source: 'graphhopper',
      })
      setDirectionsOpen(true)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      // Fallback to local OSM pedestrian graph if GraphHopper is unreachable
      const startXZ = project(startLonLat[0], startLonLat[1])
      const endXZ = project(dest.lon, dest.lat)
      const lines: [number, number][][] = features
        .filter(
          (feature: any) =>
            WALKABLE.has(String(feature.properties?.highway)) &&
            feature.properties?.foot !== 'no' &&
            feature.properties?.access !== 'private',
        )
        .flatMap((feature: any) => {
          const geometry = feature.geometry
          if (geometry?.type === 'LineString') return [geometry.coordinates]
          if (geometry?.type === 'MultiLineString') return geometry.coordinates
          return []
        })
        .map((line: any) => line.map(([lon, lat]: number[]) => project(lon, lat) as [number, number]))

      const localPts = buildLocalRoute(startXZ, endXZ, lines)
      if (localPts) {
        const distance = localPts.reduce(
          (sum, pt, idx) => (idx ? sum + Math.hypot(pt[0] - localPts[idx - 1][0], pt[1] - localPts[idx - 1][1]) : sum),
          0,
        )
        setRoute({
          points: localPts.map(pt => unproject(pt[0], pt[1])),
          distance,
          steps: buildStepsFromPoints(localPts),
          source: 'local',
        })
        setDirectionsOpen(true)
      } else {
        setRoute(null)
        setRouteError(err instanceof Error ? err.message : 'No walking route found.')
      }
    } finally {
      setRouteLoading(false)
    }
  }, [routeOriginId, routeDestId, destinations, gps, features])

  const camera = (kind: 'zoomIn' | 'zoomOut' | 'reset') =>
    setCameraAction(previous => ({ kind, id: (previous?.id ?? 0) + 1 }))

  const reset = () => {
    setMode('aerial')
    setSelected(null)
    setInfoOpen(false)
    setRoute(null)
    setRouteError('')
    camera('reset')
  }

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {})
    } else {
      document.exitFullscreen?.().catch(() => {})
    }
  }

  const walkHere = (dest: Destination) => {
    setSelected(dest)
    setWalkTarget({ lon: dest.lon, lat: dest.lat, id: Date.now() })
    setMode('street')
    setInfoOpen(false)
  }

  const navigateHere = (dest: Destination) => {
    setSelected(dest)
    setRouteDestId(dest.id)
    setDirectionsOpen(true)
    setInfoOpen(false)
    void calculateRoute(routeOriginId, dest.id)
  }

  const handleSelectDest = useCallback((dest: Destination) => pickDestination(dest, true), [pickDestination])

  return (
    <main className="app-shell">
      <TwinScene
        geojson={geojson}
        destinations={destinations}
        mode={mode}
        selected={selected}
        route={route?.points ?? null}
        gps={gps}
        layers={layers}
        cameraAction={cameraAction}
        walkTarget={walkTarget}
        onSelectDestination={handleSelectDest}
      />

      {loadError && <div className="load-error">Map data error: {loadError}</div>}

      {/* Top-Left Search & Directions Card (3DMAP style) */}
      <div ref={searchCardRef} className={`left-dock ${searchFocused ? 'focused' : ''}`}>
        <div className="glass-card search-card">
          <div className="brand-header">
            <div className="brand-left">
              <div className="brand-mark" aria-hidden="true">W</div>
              <div>
                <h1 className="brand-title">WANKHEDE STADIUM</h1>
                <p className="brand-subtitle">3D Digital Twin · Marine Lines, Mumbai</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchFocused(false)
                setDirectionsOpen(v => !v)
              }}
              className={`route-pill-btn ${directionsOpen || route ? 'active' : ''}`}
              title="Directions & Route Planner"
            >
              <Icon name="route" className="icon-sm" />
              <span>Route</span>
            </button>
          </div>

          <div className="search-input-row">
            <Icon name="search" className="icon-sm muted" />
            <input
              type="text"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onChange={e => {
                setQuery(e.target.value)
                setSearchFocused(true)
              }}
              onKeyDown={e => {
                if (e.key === 'Escape') setSearchFocused(false)
                else if (e.key === 'Enter' && filteredMatches.length > 0) {
                  pickDestination(filteredMatches[0])
                }
              }}
              placeholder="Search buildings, stations, landmarks..."
              aria-label="Search map places"
            />
            {(query || categoryFilter !== 'all') && (
              <button
                type="button"
                className="icon-clear"
                onClick={() => {
                  setQuery('')
                  setCategoryFilter('all')
                }}
                aria-label="Clear search"
              >
                <Icon name="x" className="icon-sm" />
              </button>
            )}
          </div>

          {searchFocused && (
            <div className="search-dropdown">
              <div className="filter-pills">
                {(
                  [
                    ['all', 'All'],
                    ['station', 'Stations'],
                    ['building', 'Buildings'],
                    ['landmark', 'Landmarks'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategoryFilter(id)}
                    className={`filter-pill ${categoryFilter === id ? 'active' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="dropdown-scroll">
                {!query.trim() && categoryFilter === 'all' && popularDestinations.length > 0 && (
                  <div className="dropdown-section">
                    <div className="dropdown-label amber">Popular Searches</div>
                    {popularDestinations.map((item, idx) => (
                      <button
                        key={`pop-${item.id}`}
                        type="button"
                        className="dropdown-item"
                        onClick={() => pickDestination(item)}
                      >
                        <span className="pop-badge">{idx + 1}</span>
                        <span className="item-text">
                          <strong>{item.name}</strong>
                          <small>{item.detail}</small>
                        </span>
                        <Icon name="arrow" className="icon-xs muted" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="dropdown-section">
                  <div className="dropdown-label">
                    {categoryFilter === 'all' ? 'Places & Buildings' : `${categoryFilter}s`} ({filteredMatches.length})
                  </div>
                  {filteredMatches.length > 0 ? (
                    filteredMatches.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        className={`dropdown-item ${selected?.id === item.id ? 'selected' : ''}`}
                        onClick={() => pickDestination(item)}
                      >
                        <Icon name="pin" className={`icon-sm ${item.kind}`} />
                        <span className="item-text">
                          <strong>{item.name}</strong>
                          <small>{item.zone ? `${item.zone} · ` : ''}{item.detail || item.kind}</small>
                        </span>
                        <Icon name="arrow" className="icon-xs muted" />
                      </button>
                    ))
                  ) : (
                    <div className="empty-results">No places match “{query.trim()}”.</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Directions / Route Planner Panel (3DMAP style) */}
        {directionsOpen && (
          <div className="glass-card directions-card">
            <div className="directions-head">
              <span className="directions-title">
                <Icon name="route" className="icon-sm sky" />
                GraphHopper Walking Navigation
              </span>
              {route && (
                <button
                  type="button"
                  className="reset-link"
                  onClick={() => {
                    setRoute(null)
                    setRouteError('')
                  }}
                >
                  <Icon name="reset" className="icon-xs" /> Reset
                </button>
              )}
            </div>

            <div className="field-group">
              <label>Start Location</label>
              <div className="select-row">
                <select
                  value={routeOriginId}
                  onChange={e => {
                    const nextOrigin = e.target.value
                    setRouteOriginId(nextOrigin)
                    void calculateRoute(nextOrigin, routeDestId)
                  }}
                >
                  <option value="current-position">Current Camera / Player Position</option>
                  {gps && <option value="gps-location">Live GPS ({gpsStatus})</option>}
                  <optgroup label="Railway & Metro Stations">
                    {stations.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Landmarks">
                    {landmarksList.slice(0, 25).map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Buildings">
                    {buildingsList.slice(0, 35).map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </optgroup>
                </select>
                <button type="button" className="locate-btn" onClick={requestGps} title={gpsStatus}>
                  <Icon name="gps" className="icon-xs" /> GPS
                </button>
              </div>
            </div>

            <div className="field-group">
              <label>Destination</label>
              <select
                value={routeDestId}
                onChange={e => {
                  const nextId = e.target.value
                  setRouteDestId(nextId)
                  const found = destinations.find(d => d.id === nextId)
                  if (found) setSelected(found)
                  void calculateRoute(routeOriginId, nextId)
                }}
              >
                <optgroup label="Stadium">
                  <option value="wankhede">Wankhede Stadium</option>
                </optgroup>
                <optgroup label="Railway & Metro Stations">
                  {stations.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </optgroup>
                <optgroup label="Landmarks">
                  {landmarksList.slice(0, 25).map(l => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </optgroup>
                <optgroup label="Buildings">
                  {buildingsList.slice(0, 45).map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </optgroup>
              </select>
            </div>

            <button
              type="button"
              className="primary-route-btn"
              onClick={() => void calculateRoute()}
              disabled={routeLoading}
            >
              <Icon name="gps" className="icon-sm" />
              <span>{routeLoading ? 'Calculating route…' : 'Find Walking Route'}</span>
            </button>

            {routeError && <p className="route-error">{routeError}</p>}

            {route && (
              <div className="route-result">
                <div className="route-metrics">
                  <div>
                    <small>DISTANCE</small>
                    <strong>
                      {route.distance >= 1000
                        ? `${(route.distance / 1000).toFixed(2)} km`
                        : `${Math.round(route.distance)} m`}
                    </strong>
                  </div>
                  <div>
                    <small>WALK TIME</small>
                    <strong>
                      {route.durationMs
                        ? `${Math.max(1, Math.round(route.durationMs / 60000))} min`
                        : `${Math.max(1, Math.round(route.distance / 75))} min`}
                    </strong>
                  </div>
                </div>
                <div className="route-provider-tag">
                  {route.source === 'graphhopper' ? 'Powered by GraphHopper Walking API' : 'Local OSM pedestrian graph'}
                </div>
                {route.steps.length > 0 && (
                  <div className="route-steps">
                    {route.steps.map((step, i) => (
                      <div key={i} className="route-step">
                        <span>{step.instruction}</span>
                        <small>{Math.round(step.distanceMeters)} m</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top-Right Mode Switcher + Layers + Help (3DMAP style) */}
      <div className="top-right-controls">
        <div className="mode-pill">
          <button
            type="button"
            className={mode === 'aerial' ? 'active sky' : ''}
            onClick={() => setMode('aerial')}
          >
            <Icon name="globe" className="icon-xs" />
            <span>Aerial 3D</span>
          </button>
          <button
            type="button"
            className={mode === 'street' ? 'active emerald' : ''}
            onClick={() => setMode('street')}
          >
            <Icon name="walk" className="icon-xs" />
            <span>Street Walk</span>
          </button>
          <button
            type="button"
            className={arSetupOpen || arSession ? 'active indigo' : ''}
            onClick={() => setArSetupOpen(true)}
            title="AR Navigation using live camera and GPS"
          >
            <Icon name="camera" className="icon-xs" />
            <span>AR Nav</span>
          </button>
        </div>

        <button
          type="button"
          className={`icon-square-btn ${layersOpen ? 'active' : ''}`}
          onClick={() => setLayersOpen(v => !v)}
          title="Map Layers"
          aria-label="Map Layers"
        >
          <Icon name="layers" className="icon-sm" />
        </button>

        <button
          type="button"
          className={`icon-square-btn ${helpOpen ? 'active' : ''}`}
          onClick={() => setHelpOpen(v => !v)}
          title="Controls & Help"
          aria-label="Controls & Help"
        >
          <Icon name="help" className="icon-sm" />
        </button>
      </div>

      {/* Layers Popover */}
      {layersOpen && (
        <div className="glass-card layers-popover">
          <div className="popover-head">
            <span>MAP LAYERS</span>
            <button type="button" onClick={() => setLayersOpen(false)}>
              <Icon name="x" className="icon-xs" />
            </button>
          </div>
          {(
            [
              ['satellite', 'Satellite Imagery Ground'],
              ['green', 'Ground & Greenery'],
              ['buildings', '3D Buildings'],
              ['roads', 'Roads & Sidewalks'],
              ['labels', 'Building Names & Labels'],
              ['routes', 'Navigation Routes'],
            ] as [keyof LayersState, string][]
          ).map(([key, label]) => (
            <label key={key} className="layer-row">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={e => setLayers(cur => ({ ...cur, [key]: e.target.checked }))}
              />
            </label>
          ))}
        </div>
      )}

      {/* Help & Controls Modal */}
      {helpOpen && (
        <div className="modal-backdrop" onClick={() => setHelpOpen(false)}>
          <div className="glass-card help-modal" onClick={e => e.stopPropagation()}>
            <div className="popover-head">
              <span>NAVIGATION & CONTROLS</span>
              <button type="button" onClick={() => setHelpOpen(false)}>
                <Icon name="x" className="icon-sm" />
              </button>
            </div>
            <div className="help-section">
              <h3 className="sky">Aerial 3D Mode</h3>
              <ul>
                <li>• Left-click + drag: Orbit & tilt around buildings</li>
                <li>• Right-click + drag: Pan across Marine Lines & Churchgate</li>
                <li>• Scroll wheel: Smooth zoom in / out</li>
                <li>• Click any building/landmark label: Inspect & navigate</li>
              </ul>
            </div>
            <div className="help-section">
              <h3 className="emerald">Street Walk Mode (First-Person)</h3>
              <div className="kbd-grid">
                <div><kbd>W A S D</kbd> — Walk</div>
                <div><kbd>Mouse</kbd> — Look around</div>
                <div><kbd>Shift</kbd> — Sprint</div>
                <div><kbd>Space</kbd> — Jump</div>
                <div><kbd>M</kbd> — Toggle minimap</div>
                <div><kbd>V</kbd> — Switch camera</div>
                <div><kbd>ESC</kbd> — Release mouse</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Right Google Maps-style Zoom, Compass, Reset, Fullscreen */}
      <div className="bottom-right-controls">
        <CompassButton onReset={reset} />

        {mode === 'aerial' && (
          <div className="zoom-stack">
            <button type="button" onClick={() => camera('zoomIn')} title="Zoom In">
              <Icon name="plus" className="icon-sm" />
            </button>
            <button type="button" onClick={() => camera('zoomOut')} title="Zoom Out">
              <Icon name="minus" className="icon-sm" />
            </button>
          </div>
        )}

        <button type="button" className="icon-square-btn" onClick={reset} title="Reset Map Orientation">
          <Icon name="reset" className="icon-sm" />
        </button>
        <button type="button" className="icon-square-btn" onClick={toggleFullscreen} title="Toggle Fullscreen">
          <Icon name="expand" className="icon-sm" />
        </button>
      </div>

      {/* Selected Building / Landmark Info Card (3DMAP style) */}
      {infoOpen && selected && (
        <div className="glass-card info-card">
          <div className="info-head">
            <div>
              <span className="info-zone">{selected.zone || 'Marine Lines'} · {selected.kind}</span>
              <h2>{selected.name}</h2>
            </div>
            <button type="button" onClick={() => setInfoOpen(false)} aria-label="Close info panel">
              <Icon name="x" className="icon-sm" />
            </button>
          </div>
          <span className="osm-badge">OpenStreetMap Data</span>
          <p className="info-desc">{selected.description || `${selected.name} near Wankhede Stadium, Mumbai.`}</p>
          <div className="info-actions">
            <button type="button" className="btn-emerald" onClick={() => walkHere(selected)}>
              <Icon name="walk" className="icon-xs" /> Walk Here
            </button>
            <button type="button" className="btn-sky" onClick={() => navigateHere(selected)}>
              <Icon name="gps" className="icon-xs" /> Navigate Here
            </button>
          </div>
          <button
            type="button"
            className="btn-indigo"
            onClick={() => {
              setRouteDestId(selected.id)
              setInfoOpen(false)
              setArSetupOpen(true)
            }}
          >
            <Icon name="camera" className="icon-xs" /> Start AR Nav Here
          </button>
        </div>
      )}

      {mode === 'street' && (
        <div className="walk-hint">
          <strong>Street Walk</strong>
          <span>Click scene to look · W A S D to move · Shift sprint · Space jump · V Aerial</span>
        </div>
      )}

      {mode === 'street' && <StadiumInsideHud />}

      {mode === 'street' && route && (
        <StreetRouteHud route={route} destinationName={selected?.name ?? 'Wankhede Stadium'} />
      )}

      {mode === 'street' && <MobileStreetWalkControls />}

      <Minimap
        features={features}
        destinations={destinations}
        route={route}
        gps={gps}
        selectedId={selected?.id ?? null}
        visible={minimapVisible}
        expanded={minimapExpanded}
        toggleVisible={() => setMinimapVisible(v => !v)}
        toggleExpanded={() => setMinimapExpanded(v => !v)}
        select={handleSelectDest}
      />

      {arSetupOpen && !arSession && (
        <CameraNavigationSetup
          destinations={destinations}
          initialDestinationId={selected?.id ?? routeDestId}
          onClose={() => setArSetupOpen(false)}
          onStart={(destination, start, stream) => {
            setArSetupOpen(false)
            setArSession({ destination, start, stream })
          }}
        />
      )}

      {arSession && (
        <CameraNavigation
          destination={arSession.destination}
          startPosition={arSession.start}
          initialStream={arSession.stream}
          onClose={() => setArSession(null)}
        />
      )}
    </main>
  )
}
