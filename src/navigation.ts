export interface RouteMatch {
  segmentIndex: number
  fraction: number
  position: [number, number]
  distanceFromRoute: number
  completedMeters: number
  remainingMeters: number
  totalMeters: number
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function matchRouteProgress(
  point: [number, number],
  points: [number, number][],
  previous?: RouteMatch,
): RouteMatch | null {
  if (!points.length) return null
  if (points.length === 1) {
    const gap = dist(point, points[0])
    return {
      segmentIndex: 0,
      fraction: 0,
      position: points[0],
      distanceFromRoute: gap,
      completedMeters: 0,
      remainingMeters: 0,
      totalMeters: 0,
    }
  }
  const lengths: number[] = []
  let totalMeters = 0
  for (let i = 1; i < points.length; i++) {
    const d = dist(points[i - 1], points[i])
    lengths.push(d)
    totalMeters += d
  }
  const minIndex = previous ? Math.max(0, previous.segmentIndex - 1) : 0
  let best: RouteMatch | null = null
  for (let i = minIndex; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const lenSq = dx * dx + dz * dz
    const fraction = lenSq
      ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lenSq))
      : 0
    const position: [number, number] = [a[0] + fraction * dx, a[1] + fraction * dz]
    const gap = dist(point, position)
    const completedMeters = lengths.slice(0, i).reduce((s, n) => s + n, 0) + fraction * lengths[i]
    if (previous && completedMeters < previous.completedMeters) continue
    if (!best || gap < best.distanceFromRoute) {
      best = {
        segmentIndex: i,
        fraction,
        position,
        distanceFromRoute: gap,
        completedMeters,
        remainingMeters: Math.max(0, totalMeters - completedMeters),
        totalMeters,
      }
    }
  }
  if (previous && (!best || best.completedMeters < previous.completedMeters)) {
    return { ...previous, distanceFromRoute: dist(point, previous.position) }
  }
  return best
}

export function getNextRouteTurn(
  points: [number, number][],
  match: RouteMatch,
): { instruction: string; distanceMeters: number; angleDegrees: number | null } {
  for (let i = Math.max(1, match.segmentIndex + 1); i < points.length - 1; i++) {
    const a = points[i - 1]
    const b = points[i]
    const c = points[i + 1]
    const ax = b[0] - a[0]
    const az = b[1] - a[1]
    const bx = c[0] - b[0]
    const bz = c[1] - b[1]
    const denom = Math.hypot(ax, az) * Math.hypot(bx, bz)
    if (!denom) continue
    const angle = (Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 180) / Math.PI
    if (Math.abs(angle) < 35) continue
    const distanceMeters =
      Math.max(0, dist(match.position, points[match.segmentIndex + 1])) +
      points
        .slice(match.segmentIndex + 2, i + 1)
        .reduce((s, p, j, arr) => s + dist(j ? arr[j - 1] : points[match.segmentIndex + 1], p), 0)
    return {
      instruction: Math.abs(angle) > 150 ? 'Make a U-turn' : angle > 0 ? 'Turn right' : 'Turn left',
      distanceMeters,
      angleDegrees: angle,
    }
  }
  return { instruction: 'Continue to destination', distanceMeters: match.remainingMeters, angleDegrees: null }
}

export function hasArrived(match: RouteMatch, accuracy: number, radius = 18): boolean {
  if (!Number.isFinite(accuracy) || accuracy < 0) return false
  return (
    match.remainingMeters <= Math.max(radius, Math.min(accuracy, 35)) &&
    match.distanceFromRoute <= Math.max(radius, accuracy)
  )
}
