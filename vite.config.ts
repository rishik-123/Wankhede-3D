import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

function graphHopperDevPlugin() {
  let apiKey = ''
  let baseUrl = 'https://graphhopper.com/api/1'

  const attachMiddleware = (middlewares: any) => {
    middlewares.use('/api/navigation/route', async (req: any, res: any, next: any) => {
      if (req.method !== 'POST') return next()
      if (!apiKey) {
        res.statusCode = 503
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'GRAPHHOPPER_API_KEY is not configured.' }))
        return
      }
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
          const start = body?.start
          const destination = body?.destination
          if (
            !start || !destination ||
            !Number.isFinite(start.latitude) || !Number.isFinite(start.longitude) ||
            !Number.isFinite(destination.latitude) || !Number.isFinite(destination.longitude)
          ) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'A valid start and destination are required.' }))
            return
          }

          const profile = body?.profile === 'car' ? 'car' : 'foot'
          const endpoint = new URL(`${baseUrl.replace(/\/$/, '')}/route`)
          endpoint.searchParams.set('profile', profile)
          endpoint.searchParams.set('points_encoded', 'false')
          endpoint.searchParams.set('instructions', 'true')
          endpoint.searchParams.set('locale', 'en')
          endpoint.searchParams.set('key', apiKey)
          endpoint.searchParams.append('point', `${start.latitude},${start.longitude}`)
          endpoint.searchParams.append('point', `${destination.latitude},${destination.longitude}`)

          const upstream = await fetch(endpoint)
          if (!upstream.ok) {
            res.statusCode = upstream.status === 400 ? 422 : 502
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'GraphHopper could not calculate a walking route.' }))
            return
          }
          const payload: any = await upstream.json()
          const path = payload.paths?.[0]
          const coordinates = path?.points?.coordinates
          if (!Array.isArray(coordinates) || coordinates.length < 2) {
            res.statusCode = 502
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'GraphHopper returned no usable route.' }))
            return
          }
          const points = coordinates.map((p: number[]) => [p[0], p[1]])
          const steps = (Array.isArray(path.instructions) ? path.instructions : []).map((step: any) => ({
            instruction: typeof step.text === 'string' ? step.text : 'Continue',
            streetName: typeof step.street_name === 'string' ? step.street_name : '',
            distanceMeters: Number.isFinite(step.distance) && step.distance >= 0 ? step.distance : 0,
          }))
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({
            points,
            totalDistanceMeters: path.distance,
            durationMs: path.time,
            steps,
          }))
        } catch {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Failed to process walking route request.' }))
        }
      })
    })
  }

  return {
    name: 'graphhopper-navigation-proxy',
    configResolved(config: any) {
      const env = loadEnv(config.mode, config.root, '')
      apiKey = env.GRAPHHOPPER_API_KEY || env.GRAPH_HOPPER_API_KEY || process.env.GRAPHHOPPER_API_KEY || ''
      baseUrl = env.GRAPH_HOPPER_BASE_URL || process.env.GRAPH_HOPPER_BASE_URL || 'https://graphhopper.com/api/1'
    },
    configureServer(server: any) {
      attachMiddleware(server.middlewares)
    },
    configurePreviewServer(server: any) {
      attachMiddleware(server.middlewares)
    },
  }
}

export default defineConfig({
  plugins: [react(), graphHopperDevPlugin()],
  server: {
    host: true,
    allowedHosts: true,
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three/') || id.includes('node_modules/@react-three/')) {
            return 'vendor-three'
          }
        },
      },
    },
  },
})
