type Point = [number, number]
type Edge = { a: Point; b: Point; length: number; lineIndex: number; segmentIndex: number }
type Snap = { point: Point; edge: Edge; t: number }

function nearestOnSegment(point: Point, a: Point, b: Point) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const lengthSq = dx * dx + dz * dz
  const t = lengthSq
    ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / lengthSq))
    : 0
  const projected: Point = [a[0] + t * dx, a[1] + t * dz]
  return { point: projected, t, distance: Math.hypot(projected[0] - point[0], projected[1] - point[1]) }
}

function nodeKey(point: Point) {
  return `${point[0].toFixed(1)},${point[1].toFixed(1)}`
}

class MinHeap {
  private values: { id: string; score: number }[] = []
  get size() { return this.values.length }
  push(item: { id: string; score: number }) {
    this.values.push(item)
    let index = this.values.length - 1
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (this.values[parent].score <= item.score) break
      this.values[index] = this.values[parent]
      index = parent
    }
    this.values[index] = item
  }
  pop() {
    const first = this.values[0]
    const last = this.values.pop()
    if (!last || !this.values.length) return first
    let index = 0
    while (true) {
      const left = index * 2 + 1
      const right = left + 1
      if (left >= this.values.length) break
      const child = right < this.values.length && this.values[right].score < this.values[left].score ? right : left
      if (this.values[child].score >= last.score) break
      this.values[index] = this.values[child]
      index = child
    }
    this.values[index] = last
    return first
  }
}

export function nearestRoadPoint(point: Point, lines: Point[][]): Point | null {
  let best: Point | null = null
  let bestDistance = Infinity
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const nearest = nearestOnSegment(point, line[i], line[i + 1])
      if (nearest.distance < bestDistance) {
        bestDistance = nearest.distance
        best = nearest.point
      }
    }
  }
  return best
}

export function buildLocalRoute(start: Point, end: Point, lines: Point[][]): Point[] | null {
  const edges: Edge[] = []
  const graph = new Map<string, Map<string, number>>()
  const points = new Map<string, Point>()
  const addNode = (point: Point) => {
    const id = nodeKey(point)
    if (!graph.has(id)) {
      graph.set(id, new Map())
      points.set(id, point)
    }
    return id
  }
  const connect = (a: Point, b: Point, distance = Math.hypot(b[0] - a[0], b[1] - a[1])) => {
    const ka = addNode(a), kb = addNode(b)
    if (ka === kb) return
    graph.get(ka)!.set(kb, distance)
    graph.get(kb)!.set(ka, distance)
  }

  lines.forEach((line, lineIndex) => {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (length < 0.1) continue
      connect(a, b, length)
      edges.push({ a, b, length, lineIndex, segmentIndex: i })
    }
  })
  if (!edges.length) return null

  const snap = (position: Point): Snap | null => {
    let best: Snap | null = null
    let distance = Infinity
    for (const edge of edges) {
      const nearest = nearestOnSegment(position, edge.a, edge.b)
      if (nearest.distance < distance) {
        distance = nearest.distance
        best = { point: nearest.point, edge, t: nearest.t }
      }
    }
    if (!best || distance > 60) return null
    connect(best.point, best.edge.a, best.edge.length * best.t)
    connect(best.point, best.edge.b, best.edge.length * (1 - best.t))
    return best
  }

  const startSnap = snap(start)
  const endSnap = snap(end)
  if (!startSnap || !endSnap) return null
  const startId = addNode(startSnap.point)
  const endId = addNode(endSnap.point)
  if (startSnap.edge.lineIndex === endSnap.edge.lineIndex
    && startSnap.edge.segmentIndex === endSnap.edge.segmentIndex) {
    connect(startSnap.point, endSnap.point, Math.abs(startSnap.t - endSnap.t) * startSnap.edge.length)
  }

  const distances = new Map<string, number>([[startId, 0]])
  const previous = new Map<string, string>()
  const queue = new MinHeap()
  queue.push({ id: startId, score: 0 })
  const target = points.get(endId)!
  const visited = new Set<string>()
  while (queue.size) {
    const current = queue.pop()!
    if (visited.has(current.id)) continue
    visited.add(current.id)
    if (current.id === endId) break
    const knownDistance = distances.get(current.id)
    if (knownDistance === undefined) continue
    for (const [next, weight] of graph.get(current.id) ?? []) {
      if (visited.has(next)) continue
      const nextDistance = knownDistance + weight
      if (nextDistance >= (distances.get(next) ?? Infinity)) continue
      distances.set(next, nextDistance)
      previous.set(next, current.id)
      const nextPoint = points.get(next)!
      const heuristic = Math.hypot(target[0] - nextPoint[0], target[1] - nextPoint[1])
      queue.push({ id: next, score: nextDistance + heuristic })
    }
  }
  if (startId !== endId && !previous.has(endId)) return null
  const route: Point[] = []
  let current: string | undefined = endId
  while (current) {
    const point = points.get(current)
    if (point) route.unshift(point)
    if (current === startId) break
    current = previous.get(current)
  }
  if (route[0] === undefined || nodeKey(route[0]) !== startId) return null
  return [
    ...(Math.hypot(start[0] - startSnap.point[0], start[1] - startSnap.point[1]) > 1 ? [start] : []),
    ...route,
    ...(Math.hypot(end[0] - endSnap.point[0], end[1] - endSnap.point[1]) > 1 ? [end] : []),
  ]
}

export interface GeoCoord {
  latitude: number
  longitude: number
}

export interface WalkingRouteResponse {
  points: [number, number][]
  totalDistanceMeters: number
  durationMs?: number
  steps: { instruction: string; streetName?: string; distanceMeters: number }[]
}

export async function requestWalkingRoute(
  start: GeoCoord,
  destination: GeoCoord,
  signal?: AbortSignal,
  profile: 'foot' | 'car' = 'foot',
): Promise<WalkingRouteResponse> {
  const response = await fetch('/api/navigation/route', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({ start, destination, profile }),
  })
  const data = (await response.json().catch(() => ({}))) as Partial<WalkingRouteResponse> & { error?: string }
  if (!response.ok) {
    throw new Error(data.error || 'Walking route is unavailable.')
  }
  if (
    !Array.isArray(data.points) ||
    data.points.length < 2 ||
    !Number.isFinite(data.totalDistanceMeters)
  ) {
    throw new Error('Walking route provider returned invalid route data.')
  }
  return {
    points: data.points,
    totalDistanceMeters: data.totalDistanceMeters!,
    durationMs: data.durationMs,
    steps: Array.isArray(data.steps) ? data.steps : [],
  }
}

export function buildStepsFromPoints(points: Point[]): { instruction: string; distanceMeters: number }[] {
  if (points.length < 2) return []
  const steps: { instruction: string; distanceMeters: number }[] = []
  let legDist = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1])
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1]
    const ax = b[0] - a[0], az = b[1] - a[1]
    const bx = c[0] - b[0], bz = c[1] - b[1]
    const nextDist = Math.hypot(bx, bz)
    const denom = Math.hypot(ax, az) * nextDist
    const angle = denom ? (Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * 180) / Math.PI : 0
    if (Math.abs(angle) >= 35) {
      steps.push({
        instruction: Math.abs(angle) > 145 ? 'Make a U-turn' : angle > 0 ? 'Turn right' : 'Turn left',
        distanceMeters: Math.round(legDist),
      })
      legDist = nextDist
    } else {
      legDist += nextDist
    }
  }
  steps.push({ instruction: 'Arrive at destination', distanceMeters: Math.round(legDist) })
  return steps
}
