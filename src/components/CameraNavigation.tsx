import { useEffect, useMemo, useRef, useState } from 'react'
import { haversineMeters, project, unproject } from '../geo'
import { getNextRouteTurn, hasArrived, matchRouteProgress, type RouteMatch } from '../navigation'
import { requestWalkingRoute } from '../routing'
import type { Destination } from '../types'

export interface PhoneStartPosition {
  latitude: number
  longitude: number
  accuracy: number
}

export function CameraNavigationSetup({
  destinations,
  initialDestinationId,
  onStart,
  onClose,
}: {
  destinations: Destination[]
  initialDestinationId: string
  onStart: (destination: Destination, start: PhoneStartPosition, stream: MediaStream) => void
  onClose: () => void
}) {
  const stations = useMemo(() => destinations.filter(d => d.kind === 'station'), [destinations])
  const landmarks = useMemo(() => destinations.filter(d => d.kind === 'landmark').slice(0, 30), [destinations])
  const buildings = useMemo(() => destinations.filter(d => d.kind === 'building').slice(0, 45), [destinations])
  const [destinationId, setDestinationId] = useState(() =>
    destinations.some(d => d.id === initialDestinationId) ? initialDestinationId : 'wankhede',
  )
  const [start, setStart] = useState<PhoneStartPosition | null>(null)
  const [loadingLocation, setLoadingLocation] = useState(false)
  const [startingNavigation, setStartingNavigation] = useState(false)
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  const destination = destinations.find(d => d.id === destinationId)
  useEffect(() => () => { mountedRef.current = false }, [])

  const locate = () => {
    setError('')
    if (!window.isSecureContext || !navigator.geolocation) {
      setError('Phone location requires HTTPS and location access. Use normal directions if unavailable.')
      return
    }
    setLoadingLocation(true)
    navigator.geolocation.getCurrentPosition(
      position => {
        if (!mountedRef.current) return
        if (position.coords.accuracy > 65) {
          setLoadingLocation(false)
          setError(`GPS accuracy is ±${Math.round(position.coords.accuracy)} m. Move outdoors and retry.`)
          return
        }
        setStart({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })
        setLoadingLocation(false)
      },
      geoError => {
        if (!mountedRef.current) return
        setLoadingLocation(false)
        setError(
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission was denied. Allow it in browser settings and retry.'
            : 'Could not get a location fix. Move outdoors and retry.',
        )
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }

  const startNavigation = async () => {
    if (!start || !destination || startingNavigation) return
    setError('')
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Rear camera access requires HTTPS and a supported browser.')
      return
    }
    setStartingNavigation(true)
    let stream: MediaStream | null = null
    try {
      const deviceOrientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<string>
      }
      const orientationPermission = deviceOrientation.requestPermission?.().catch(() => 'denied')
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      await orientationPermission
      if (!mountedRef.current) {
        stream.getTracks().forEach(t => t.stop())
        return
      }
      onStart(destination, start, stream)
    } catch (cameraError) {
      stream?.getTracks().forEach(t => t.stop())
      if (!mountedRef.current) return
      setStartingNavigation(false)
      setError(
        cameraError instanceof Error && cameraError.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in browser settings and retry.'
          : 'Could not start the rear camera. Check that another app is not using it, then retry.',
      )
    }
  }

  return (
    <div className="ar-overlay" role="dialog" aria-modal="true" aria-label="Set up AR navigation">
      <div className="ar-setup-card">
        <button type="button" className="ar-back-btn" onClick={onClose}>
          ← Back to 3D map
        </button>
        <div className="ar-setup-title">
          <div className="ar-icon-badge">⌖</div>
          <div>
            <h1>AR Navigation</h1>
            <p>Choose your phone location and destination</p>
          </div>
        </div>

        <div className="ar-field">
          <label htmlFor="ar-start">START POINT</label>
          <div id="ar-start" className="ar-gps-box">
            <div>
              <strong>My current phone location</strong>
              <small>
                {start ? `GPS ready · accuracy ±${Math.round(start.accuracy)} m` : 'Use GPS to set the start point'}
              </small>
            </div>
            <button type="button" onClick={locate} disabled={loadingLocation}>
              {loadingLocation ? 'Locating…' : start ? 'Refresh' : 'Use GPS'}
            </button>
          </div>
        </div>

        <div className="ar-field">
          <label htmlFor="ar-destination">DESTINATION / BUILDING</label>
          <select
            id="ar-destination"
            value={destinationId}
            onChange={e => setDestinationId(e.target.value)}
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
              {landmarks.map(l => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </optgroup>
            <optgroup label="Buildings">
              {buildings.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </optgroup>
          </select>
        </div>

        {error && <p className="ar-error" role="alert">{error}</p>}
        <p className="ar-note">
          After you start, phone GPS tracks your position via GraphHopper and the rear camera shows live turn-by-turn guidance.
        </p>
        <button
          type="button"
          className="ar-start-btn"
          disabled={!start || !destination || startingNavigation}
          onClick={startNavigation}
        >
          {startingNavigation ? 'Opening camera…' : 'Start AR Navigation'}
        </button>
      </div>
    </div>
  )
}

interface Fix {
  x: number
  z: number
  accuracy: number
}

export function CameraNavigation({
  destination,
  startPosition,
  initialStream,
  onClose,
}: {
  destination: Destination
  startPosition: PhoneStartPosition
  initialStream: MediaStream
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const watchRef = useRef<number | null>(null)
  const lastFixRef = useRef<{ fix: Fix; time: number } | null>(null)
  const deviationRef = useRef(0)
  const reroutingRef = useRef(false)
  const matchRef = useRef<RouteMatch | null>(null)
  const autoStartedRef = useRef(false)
  const mountedRef = useRef(true)
  const routeRef = useRef<[number, number][] | null>(null)
  const initialDistanceRef = useRef<number | null>(null)
  const progressRef = useRef(0)

  const [fix, setFix] = useState<Fix | null>(null)
  const [routePts, setRoutePts] = useState<[number, number][] | null>(null)
  const [heading, setHeading] = useState<number | null>(null)
  const [status, setStatus] = useState('Starting GPS and camera…')
  const [error, setError] = useState('')

  useEffect(() => {
    mountedRef.current = true
    const onOrientation = (event: DeviceOrientationEvent) => {
      const compass = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading
      if (typeof compass === 'number' && Number.isFinite(compass)) setHeading(compass)
      else if (event.absolute && event.alpha !== null) setHeading((360 - event.alpha + 360) % 360)
    }
    window.addEventListener('deviceorientation', onOrientation)
    return () => {
      mountedRef.current = false
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = null
      window.removeEventListener('deviceorientation', onOrientation)
    }
  }, [])

  useEffect(() => {
    if (autoStartedRef.current) return
    autoStartedRef.current = true

    const run = async () => {
      try {
        streamRef.current = initialStream
        const [startX, startZ] = project(startPosition.longitude, startPosition.latitude)
        const firstFix = { x: startX, z: startZ, accuracy: startPosition.accuracy }
        const straightKm = haversineMeters(
          [startPosition.longitude, startPosition.latitude],
          [destination.lon, destination.lat],
        )
        const profile: 'foot' | 'car' = straightKm > 5000 ? 'car' : 'foot'
        const gh = await requestWalkingRoute(
          { latitude: startPosition.latitude, longitude: startPosition.longitude },
          { latitude: destination.lat, longitude: destination.lon },
          undefined,
          profile,
        )
        if (!mountedRef.current) {
          initialStream.getTracks().forEach(t => t.stop())
          return
        }
        if (videoRef.current) {
          videoRef.current.srcObject = initialStream
          await videoRef.current.play()
        }
        const xzPoints = gh.points.map(([lon, lat]) => project(lon, lat))
        lastFixRef.current = { fix: firstFix, time: Date.now() }
        routeRef.current = xzPoints
        initialDistanceRef.current = gh.totalDistanceMeters
        matchRef.current = null
        setRoutePts(xzPoints)
        setFix(firstFix)
        setStatus('GPS navigation active')

        watchRef.current = navigator.geolocation.watchPosition(
          position => {
            if (!mountedRef.current) return
            const accuracy = position.coords.accuracy
            if (!Number.isFinite(accuracy) || accuracy > 65) {
              setStatus(`GPS accuracy ±${Math.round(accuracy)} m. Waiting for steadier fix…`)
              return
            }
            const [x, z] = project(position.coords.longitude, position.coords.latitude)
            const now = position.timestamp || Date.now()
            const previous = lastFixRef.current
            const filtered = previous
              ? {
                  x: previous.fix.x + (x - previous.fix.x) * 0.35,
                  z: previous.fix.z + (z - previous.fix.z) * 0.35,
                  accuracy,
                }
              : { x, z, accuracy }
            lastFixRef.current = { fix: filtered, time: now }
            setFix(filtered)

            const activeRoute = routeRef.current
            const match = activeRoute
              ? matchRouteProgress([filtered.x, filtered.z], activeRoute, matchRef.current ?? undefined)
              : null
            if (match) matchRef.current = match
            deviationRef.current =
              match && match.distanceFromRoute > Math.max(25, accuracy * 1.5) ? deviationRef.current + 1 : 0
            if (!activeRoute || (deviationRef.current >= 3 && !reroutingRef.current)) {
              reroutingRef.current = true
              setStatus('Rerouting…')
              const [lon, lat] = unproject(filtered.x, filtered.z)
              const distToDest = haversineMeters([lon, lat], [destination.lon, destination.lat])
              void requestWalkingRoute(
                { latitude: lat, longitude: lon },
                { latitude: destination.lat, longitude: destination.lon },
                undefined,
                distToDest > 5000 ? 'car' : 'foot',
              )
                .then(next => {
                  if (!mountedRef.current) return
                  const nextXZ = next.points.map(([lo, la]) => project(lo, la))
                  routeRef.current = nextXZ
                  initialDistanceRef.current = next.totalDistanceMeters
                  matchRef.current = null
                  setRoutePts(nextXZ)
                  deviationRef.current = 0
                  setStatus('GPS navigation active')
                })
                .catch(() => {
                  if (mountedRef.current) setStatus('Off route. Rerouting unavailable.')
                })
                .finally(() => {
                  reroutingRef.current = false
                })
            } else {
              setStatus('GPS navigation active')
            }
            if (position.coords.heading !== null && position.coords.speed !== null && position.coords.speed > 1.2) {
              setHeading(position.coords.heading)
            }
          },
          geoError => {
            if (geoError.code === geoError.PERMISSION_DENIED && mountedRef.current) {
              setError('Location access was denied. Exit to normal directions.')
            } else if (mountedRef.current) {
              setStatus('GPS signal temporarily unavailable…')
            }
          },
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
        )
      } catch (err) {
        initialStream.getTracks().forEach(t => t.stop())
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Walking route is unavailable.')
        }
      }
    }

    void run()
  }, [initialStream, startPosition, destination])

  const match = fix && routePts ? matchRouteProgress([fix.x, fix.z], routePts, matchRef.current ?? undefined) : null
  if (match) matchRef.current = match
  const nextTurn = routePts && match ? getNextRouteTurn(routePts, match) : null
  const turnInstruction = nextTurn?.instruction ?? 'Finding route…'
  const nextDistance = nextTurn?.distanceMeters ?? null
  const nextPoint =
    routePts && match ? routePts[Math.min(match.segmentIndex + 1, routePts.length - 1)] : undefined

  let arrowAngle = 0
  if (fix && nextPoint && heading !== null) {
    const bearing = ((Math.atan2(nextPoint[0] - fix.x, -(nextPoint[1] - fix.z)) * 180) / Math.PI + 360) % 360
    arrowAngle = ((bearing - heading + 540) % 360) - 180
  }

  const arrived = Boolean(match && fix && hasArrived(match, fix.accuracy))
  const ghTotal = initialDistanceRef.current
  const ratioRemaining =
    match && match.totalMeters > 0 ? Math.max(0, Math.min(1, match.remainingMeters / match.totalMeters)) : 1
  const remaining = arrived
    ? 0
    : ghTotal !== null
      ? ghTotal * ratioRemaining
      : match?.remainingMeters
  const covered =
    ghTotal !== null
      ? Math.max(0, ghTotal - (remaining ?? ghTotal))
      : match?.completedMeters ?? 0
  const progress =
    ghTotal && remaining !== undefined
      ? (progressRef.current = Math.max(
          progressRef.current,
          Math.min(100, Math.max(0, (covered / ghTotal) * 100)),
        ))
      : progressRef.current

  return (
    <div className="ar-live" role="dialog" aria-label="Camera navigation">
      <video ref={videoRef} className="ar-video" autoPlay muted playsInline />
      <div className="ar-scrim" />
      <div className="ar-hud">
        <header className="ar-hud-head">
          <div>
            <small>CAMERA GUIDANCE · GPS</small>
            <h1>{destination.name}</h1>
          </div>
          <button type="button" onClick={onClose} aria-label="Exit camera navigation">✕</button>
        </header>

        <section className="ar-hud-center">
          {fix ? (
            <>
              <div className="ar-arrow-ring">
                <span style={{ transform: `rotate(${arrowAngle}deg)` }}>↑</span>
              </div>
              <div className="ar-turn-box">
                <strong>{arrived ? 'You have arrived' : turnInstruction}</strong>
                <span>
                  {arrived
                    ? destination.name
                    : nextDistance === null
                      ? 'Finding route…'
                      : `${Math.round(nextDistance)} m to next turn`}
                </span>
              </div>
            </>
          ) : (
            <div className="ar-turn-box">
              <strong>Locating…</strong>
              <span>{status}</span>
            </div>
          )}
        </section>

        <footer className="ar-hud-foot">
          <div className="ar-progress-card">
            <div className="ar-progress-top">
              <span>To {destination.name}</span>
              <span>
                {remaining === undefined
                  ? '—'
                  : arrived
                    ? 'Arrived'
                    : remaining >= 1000
                      ? `${(remaining / 1000).toFixed(2)} km left`
                      : `${Math.round(remaining)} m left`}
              </span>
            </div>
            <div className="ar-progress-track">
              <div className="ar-progress-fill" style={{ width: `${arrived ? 100 : progress}%` }} />
            </div>
            <small>
              {match
                ? `${covered >= 1000 ? `${(covered / 1000).toFixed(2)} km` : `${Math.round(covered)} m`} covered · `
                : ''}
              {status}
              {fix ? ` · GPS ±${Math.round(fix.accuracy)} m` : ''}
            </small>
          </div>
          {error && <div className="ar-error">{error}</div>}
          <button type="button" className="ar-exit-btn" onClick={onClose}>
            Exit to 3D map
          </button>
        </footer>
      </div>
    </div>
  )
}
