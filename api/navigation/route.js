const requestsByClient = new Map()

function send(res, status, body) {
  return res.status(status).setHeader('Cache-Control', 'no-store').json(body)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return send(res, 405, { error: 'Method not allowed.' })
  }

  const apiKey = process.env.GRAPHHOPPER_API_KEY || process.env.GRAPH_HOPPER_API_KEY
  if (!apiKey) {
    return send(res, 503, { error: 'External walking routes are not configured on this server.' })
  }

  const now = Date.now()
  const forwarded = req.headers['x-forwarded-for']
  const client = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : 'unknown'
  const previous = requestsByClient.get(client)
  if (previous && now - previous.startedAt < 60_000 && previous.count >= 30) {
    res.setHeader('Retry-After', '60')
    return send(res, 429, { error: 'Too many route requests. Wait a minute and try again.' })
  }
  requestsByClient.set(
    client,
    previous && now - previous.startedAt < 60_000
      ? { startedAt: previous.startedAt, count: previous.count + 1 }
      : { startedAt: now, count: 1 },
  )

  let body = req.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      return send(res, 400, { error: 'Request body must be valid JSON.' })
    }
  }

  const validPoint = (point) =>
    point &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 85 &&
    Math.abs(point.longitude) <= 180

  if (!validPoint(body?.start) || !validPoint(body?.destination)) {
    return send(res, 400, { error: 'A valid start and destination are required.' })
  }

  const profile = body?.profile === 'car' ? 'car' : 'foot'
  const baseUrl = (process.env.GRAPH_HOPPER_BASE_URL || 'https://graphhopper.com/api/1').replace(/\/$/, '')
  const endpoint = new URL(`${baseUrl}/route`)
  endpoint.searchParams.set('profile', profile)
  endpoint.searchParams.set('points_encoded', 'false')
  endpoint.searchParams.set('instructions', 'true')
  endpoint.searchParams.set('locale', 'en')
  endpoint.searchParams.set('key', apiKey)
  endpoint.searchParams.append('point', `${body.start.latitude},${body.start.longitude}`)
  endpoint.searchParams.append('point', `${body.destination.latitude},${body.destination.longitude}`)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  let upstream
  try {
    upstream = await fetch(endpoint, { signal: controller.signal })
  } catch {
    return send(res, 502, { error: 'The walking route provider could not be reached.' })
  } finally {
    clearTimeout(timeout)
  }

  if (!upstream.ok) {
    return send(res, upstream.status === 400 ? 422 : 502, {
      error: 'The walking route provider could not calculate a route.',
    })
  }

  let payload
  try {
    payload = await upstream.json()
  } catch {
    return send(res, 502, { error: 'The walking route provider returned an invalid response.' })
  }

  const path = payload.paths?.[0]
  const coordinates = path?.points?.coordinates
  if (!Array.isArray(coordinates) || coordinates.length < 2 || !Number.isFinite(path.distance) || path.distance < 0) {
    return send(res, 502, { error: 'The walking route provider returned no usable route.' })
  }

  const points = coordinates.map((point) =>
    Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) ? [point[0], point[1]] : null,
  )
  if (points.some((point) => !point)) {
    return send(res, 502, { error: 'The walking route provider returned invalid route geometry.' })
  }

  const steps = (Array.isArray(path.instructions) ? path.instructions : []).map((step) => ({
    instruction: typeof step.text === 'string' ? step.text : 'Continue',
    streetName: typeof step.street_name === 'string' ? step.street_name : '',
    distanceMeters: Number.isFinite(step.distance) && step.distance >= 0 ? step.distance : 0,
  }))

  return send(res, 200, {
    points,
    totalDistanceMeters: path.distance,
    durationMs: Number.isFinite(path.time) ? path.time : undefined,
    steps,
  })
}
