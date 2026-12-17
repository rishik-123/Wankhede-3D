import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as THREE from 'three'
import { project, STADIUM } from '../geo'
import { getStadiumFloorHeight } from './WankhedeStadiumInterior'
import type { Destination, GpsFix, LayersState, ViewMode } from '../types'

type Props = {
  features: any[]
  mode: ViewMode
  selected: Destination | null
  route: [number, number][] | null
  gps: GpsFix | null
  layers: LayersState
  selectedFocus: [number, number] | null
  cameraAction: { kind: 'zoomIn' | 'zoomOut' | 'reset'; id: number } | null
}

type Building = {
  id: string
  name: string
  polygon: [number, number][]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  height: number
  levels: number
  category: string
}
type MatrixData = { position: THREE.Vector3; rotation: THREE.Quaternion; scale: THREE.Vector3 }

const Y_AXIS = new THREE.Vector3(0, 1, 0)
const BOX = new THREE.BoxGeometry(1, 1, 1)

function polygons(feature: any): number[][][][] {
  if (feature.geometry?.type === 'Polygon') return [feature.geometry.coordinates]
  if (feature.geometry?.type === 'MultiPolygon') return feature.geometry.coordinates
  return []
}

function makeShape(rings: number[][][]) {
  if (!rings[0] || rings[0].length < 4) return null
  const toShapePath = (ring: number[][], path: THREE.Path) => {
    ring.slice(0, ring.length - 1).forEach(([lon, lat], index) => {
      const [x, z] = project(lon, lat)
      if (index === 0) path.moveTo(x, -z)
      else path.lineTo(x, -z)
    })
    path.closePath()
  }
  const shape = new THREE.Shape()
  toShapePath(rings[0], shape)
  for (const ring of rings.slice(1)) {
    const hole = new THREE.Path()
    toShapePath(ring, hole)
    shape.holes.push(hole)
  }
  return shape
}

function getLines(geometry: any): number[][][] {
  if (geometry?.type === 'LineString') return [geometry.coordinates]
  if (geometry?.type === 'MultiLineString') return geometry.coordinates
  return []
}

function deterministicHash(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function estimatedFloors(feature: any, polygon: [number, number][]) {
  const props = feature.properties ?? {}
  const tagged = Number.parseFloat(String(props['building:levels'] ?? ''))
  if (Number.isFinite(tagged) && tagged > 0) return { floors: Math.min(35, tagged), tagged: true }
  const xs = polygon.map(point => point[0])
  const zs = polygon.map(point => point[1])
  const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs))
  const building = String(props.building ?? '')
  const hash = deterministicHash(String(feature.id ?? props['@id'] ?? 'building'))
  if (/hospital|university|commercial|office|hotel|apartments/.test(building)) {
    return { floors: Math.min(12, 4 + hash % (area > 1200 ? 6 : 3)), tagged: false }
  }
  if (area < 90) return { floors: 1 + (hash % 2), tagged: false }
  if (area < 300) return { floors: 2 + (hash % 3), tagged: false }
  if (area < 900) return { floors: 3 + (hash % 4), tagged: false }
  return { floors: 5 + (hash % 4), tagged: false }
}

function extractBuildings(features: any[]) {
  const result: Building[] = []
  for (const feature of features) {
    const props = feature.properties ?? {}
    if (!props.building || ['stadium', 'roof'].includes(String(props.building))) continue
    if (feature.id === 'relation/7432173' || feature.id === 'way/402022935') continue
    for (const polygonRings of polygons(feature)) {
      if (!polygonRings[0] || polygonRings[0].length < 4) continue
      const polygon = polygonRings[0].map(([lon, lat]) => project(lon, lat) as [number, number])
      const center: [number, number] = [
        polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length,
        polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length,
      ]
      if (Math.hypot(center[0], center[1]) > 850) continue
      const estimate = estimatedFloors(feature, polygon)
      const rawHeight = Number.parseFloat(String(props.height ?? ''))
      const height = Number.isFinite(rawHeight) ? rawHeight : estimate.floors * 3.2
      result.push({
        id: String(feature.id ?? result.length),
        name: String(props.name ?? ''),
        polygon,
        bounds: {
          minX: Math.min(...polygon.map(point => point[0])),
          maxX: Math.max(...polygon.map(point => point[0])),
          minZ: Math.min(...polygon.map(point => point[1])),
          maxZ: Math.max(...polygon.map(point => point[1])),
        },
        height: Math.max(3, Math.min(115, height)),
        levels: estimate.floors,
        category: String(props.building),
      })
    }
  }
  return result
}

type StyleKey = 'commercial' | 'heritage' | 'civic' | 'residential' | 'urban'

type StyleSpec = {
  wallBg: string
  bandColor: string
  frameColor: string
  glassColor: string
  glassHighlight: string
  roofColor: string
  roughness: number
  metalness: number
}

const BUILDING_STYLES: Record<StyleKey, StyleSpec> = {
  commercial: {
    wallBg: '#466178',
    bandColor: '#2d4152',
    frameColor: '#7b98b0',
    glassColor: '#1d3549',
    glassHighlight: '#5ca4c9',
    roofColor: '#4b5563',
    roughness: 0.42,
    metalness: 0.35,
  },
  heritage: {
    wallBg: '#bf7956',
    bandColor: '#9e5d3f',
    frameColor: '#e5ccb3',
    glassColor: '#26211e',
    glassHighlight: '#6b584b',
    roofColor: '#7c5c4a',
    roughness: 0.85,
    metalness: 0.04,
  },
  civic: {
    wallBg: '#c2a165',
    bandColor: '#9e8049',
    frameColor: '#eadbc0',
    glassColor: '#232c36',
    glassHighlight: '#5b7285',
    roofColor: '#69645b',
    roughness: 0.78,
    metalness: 0.08,
  },
  residential: {
    wallBg: '#c78c6d',
    bandColor: '#a66d50',
    frameColor: '#e8ddd1',
    glassColor: '#222d38',
    glassHighlight: '#537187',
    roofColor: '#6e655f',
    roughness: 0.84,
    metalness: 0.03,
  },
  urban: {
    wallBg: '#9aa694',
    bandColor: '#7b8775',
    frameColor: '#dde3da',
    glassColor: '#212e38',
    glassHighlight: '#55758a',
    roofColor: '#5e646b',
    roughness: 0.82,
    metalness: 0.05,
  },
}

function classifyStyle(building: Building): StyleKey {
  const cat = building.category.toLowerCase()
  if (/commercial|office/.test(cat)) return 'commercial'
  if (/college|school|university|hospital|train_station|public/.test(cat)) return 'heritage'
  if (/government|townhall|police|hotel/.test(cat)) return 'civic'
  if (/apartments|residential/.test(cat)) return 'residential'
  const bucket = deterministicHash(building.id) % 3
  return bucket === 0 ? 'residential' : bucket === 1 ? 'urban' : 'commercial'
}

function createFacadeTexture(spec: StyleSpec): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  // Base wall
  ctx.fillStyle = spec.wallBg
  ctx.fillRect(0, 0, size, size)

  // Subtle vertical plaster/panel variation
  ctx.fillStyle = 'rgba(255,255,255,0.04)'
  for (let x = 0; x < size; x += 32) {
    if ((x / 32) % 2 === 0) ctx.fillRect(x, 0, 16, size)
  }

  // 4 floors x 4 window columns per 12m x 12m tile
  const cols = 4
  const rows = 4
  const cellW = size / cols
  const cellH = size / rows

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH
    // Horizontal floor slab / cornice band
    ctx.fillStyle = spec.bandColor
    ctx.fillRect(0, y0, size, 7)

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW
      const padX = 11
      const padTop = 14
      const winW = cellW - padX * 2
      const winH = cellH - padTop - 10

      // Window outer frame / sill
      ctx.fillStyle = spec.frameColor
      ctx.fillRect(x0 + padX - 2, y0 + padTop - 2, winW + 4, winH + 4)

      // Dark glass pane
      ctx.fillStyle = spec.glassColor
      ctx.fillRect(x0 + padX, y0 + padTop, winW, winH)

      // Subtle sky reflection gradient inside glass
      ctx.fillStyle = spec.glassHighlight
      ctx.globalAlpha = 0.28
      ctx.fillRect(x0 + padX + 2, y0 + padTop + 2, winW - 4, winH * 0.42)
      ctx.globalAlpha = 1

      // Center mullion
      ctx.fillStyle = spec.frameColor
      ctx.fillRect(x0 + padX + winW * 0.5 - 1, y0 + padTop, 2, winH)
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1 / 12, 1 / 12)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function buildingTint(building: Building): THREE.Color {
  const tints = ['#ffffff', '#f5eee6', '#ebf0f5', '#f2e8df', '#e8ede6']
  return new THREE.Color(tints[deterministicHash(building.id) % tints.length])
}

function buildBuildingGeometry(buildings: Building[]) {
  const buckets: Record<StyleKey, THREE.BufferGeometry[]> = {
    commercial: [],
    heritage: [],
    civic: [],
    residential: [],
    urban: [],
  }
  const tankData: MatrixData[] = []

  for (const building of buildings) {
    const featureShape = makeShape([building.polygon.map(([x, z]) => [
      STADIUM.lon + x / (111320 * Math.cos(STADIUM.lat * Math.PI / 180)),
      STADIUM.lat + z / 111320,
    ])])
    if (!featureShape) continue
    const geometry = new THREE.ExtrudeGeometry(featureShape, { depth: building.height, bevelEnabled: false, curveSegments: 1 })
    geometry.rotateX(-Math.PI / 2)

    const tint = buildingTint(building)
    const pos = geometry.attributes.position
    const colors = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      const shade = 0.86 + 0.14 * Math.min(1, y / Math.max(4, building.height))
      colors[i * 3] = Math.min(1, tint.r * shade)
      colors[i * 3 + 1] = Math.min(1, tint.g * shade)
      colors[i * 3 + 2] = Math.min(1, tint.b * shade)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    buckets[classifyStyle(building)].push(geometry)

    if (building.levels >= 3 && building.polygon.length >= 3) {
      const a = building.polygon[0]
      const b = building.polygon[1]
      const dx = b[0] - a[0], dz = b[1] - a[1]
      const len = Math.hypot(dx, dz)
      if (len > 8) {
        const yaw = Math.atan2(-dz, dx)
        const position = new THREE.Vector3((a[0] + b[0]) / 2, building.height + 0.65, (a[1] + b[1]) / 2)
        tankData.push({ position, rotation: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw), scale: new THREE.Vector3(2.2, 1.3, 2.2) })
      }
    }
  }

  const mergedByStyle = (Object.keys(buckets) as StyleKey[]).map(style => {
    const list = buckets[style]
    const merged = list.length ? mergeGeometries(list, true) : null
    list.forEach(g => g.dispose())
    if (merged) {
      // Collapse per-building groups into 2 clean material groups: 0 = roof caps, 1 = side walls
      const capIndices: number[] = []
      const wallIndices: number[] = []
      const indexAttr = merged.getIndex()
      const arr = indexAttr?.array
      for (const grp of merged.groups) {
        const target = grp.materialIndex === 0 ? capIndices : wallIndices
        for (let i = grp.start; i < grp.start + grp.count; i++) {
          target.push(arr ? arr[i] : i)
        }
      }
      merged.setIndex([...capIndices, ...wallIndices])
      merged.clearGroups()
      merged.addGroup(0, capIndices.length, 0)
      merged.addGroup(capIndices.length, wallIndices.length, 1)
    }
    return { style, geometry: merged ?? new THREE.BufferGeometry() }
  })

  return { mergedByStyle, tankData }
}

function makeRoadGeometry(features: any[]) {
  type RibbonData = { positions: number[]; indices: number[] }
  const asphalt: RibbonData = { positions: [], indices: [] }
  const footpath: RibbonData = { positions: [], indices: [] }
  const markings: RibbonData = { positions: [], indices: [] }
  const ballast: RibbonData = { positions: [], indices: [] }
  const rails: RibbonData = { positions: [], indices: [] }
  const pushRibbon = (out: RibbonData, points: [number, number][], width: number, y: number, offset = 0) => {
    if (points.length < 2) return
    const left: [number, number][] = []
    const right: [number, number][] = []
    for (let i = 0; i < points.length; i++) {
      const before = points[Math.max(0, i - 1)]
      const after = points[Math.min(points.length - 1, i + 1)]
      const d1 = new THREE.Vector2(points[i][0] - before[0], points[i][1] - before[1]).normalize()
      const d2 = new THREE.Vector2(after[0] - points[i][0], after[1] - points[i][1]).normalize()
      const n1 = new THREE.Vector2(-d1.y, d1.x)
      const n2 = new THREE.Vector2(-d2.y, d2.x)
      const normal = i === 0 ? n2 : i === points.length - 1 ? n1 : n1.add(n2).normalize()
      const miter = i === 0 || i === points.length - 1 ? 1 : Math.min(1.8, 1 / Math.max(0.55, normal.dot(n2)))
      const nx = normal.x
      const nz = normal.y
      const half = width / 2 * miter
      left.push([points[i][0] + nx * (offset + half), points[i][1] + nz * (offset + half)])
      right.push([points[i][0] + nx * (offset - half), points[i][1] + nz * (offset - half)])
    }
    const start = out.positions.length / 3
    for (let i = 0; i < points.length; i++) out.positions.push(left[i][0], y, left[i][1], right[i][0], y, right[i][1])
    for (let i = 0; i < points.length - 1; i++) {
      const a = start + i * 2
      out.indices.push(a, a + 2, a + 3, a, a + 3, a + 1)
    }
  }
  const pathKinds = new Set(['footway', 'pedestrian', 'path', 'steps', 'cycleway'])
  for (const feature of features) {
    const props = feature.properties ?? {}
    if (props.railway === 'rail') {
      for (const coordinates of getLines(feature.geometry)) {
        const points = coordinates
          .map(([lon, lat]) => project(lon, lat) as [number, number])
          .filter(([x, z]) => Math.hypot(x, z) <= 1050)
        if (points.length < 2) continue
        pushRibbon(ballast, points, 4.2, 0.04)
        pushRibbon(rails, points, 0.12, 0.11, 0.85)
        pushRibbon(rails, points, 0.12, 0.11, -0.85)
      }
      continue
    }
    const highway = String(props.highway ?? '')
    if (!highway) continue
    let width = Number.parseFloat(String(props.width ?? ''))
    if (!Number.isFinite(width) || width < 1 || width > 40) {
      width = ({ primary: 12, secondary: 9, tertiary: 7, residential: 6, unclassified: 5.5, service: 4.5, living_street: 5, track: 3.5 } as Record<string, number>)[highway] ?? (pathKinds.has(highway) ? 1.8 : 5)
    }
    const isPath = pathKinds.has(highway)
    for (const coordinates of getLines(feature.geometry)) {
      const points = coordinates
        .map(([lon, lat]) => project(lon, lat) as [number, number])
        .filter(([x, z]) => Math.hypot(x, z) <= 1000)
      if (points.length < 2) continue
      if (isPath) {
        pushRibbon(footpath, points, width, 0.08)
      } else {
        pushRibbon(asphalt, points, width, 0.025)
        if (width >= 8 && points.length > 1) {
          for (let i = 0; i < points.length - 1; i += 2) {
            const a = points[i], b = points[i + 1]
            const distance = Math.hypot(b[0] - a[0], b[1] - a[1])
            if (distance < 7) continue
            const dashEnd: [number, number] = [a[0] + (b[0] - a[0]) * 0.42, a[1] + (b[1] - a[1]) * 0.42]
            pushRibbon(markings, [a, dashEnd], 0.16, 0.075)
          }
        }
        const offset = width / 2 + 1.5
        pushRibbon(footpath, points, 1.6, 0.085, offset)
        pushRibbon(footpath, points, 1.6, 0.085, -offset)
      }
    }
  }
  const geo = (ribbon: RibbonData) => {
    const geometry = new THREE.BufferGeometry()
    if (!ribbon.positions.length) return geometry
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(ribbon.positions, 3))
    geometry.setIndex(ribbon.indices)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
  return {
    asphalt: geo(asphalt),
    footpath: geo(footpath),
    markings: geo(markings),
    ballast: geo(ballast),
    rails: geo(rails),
  }
}

function Instances({ data, color }: { data: MatrixData[]; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!ref.current) return
    const matrix = new THREE.Matrix4()
    data.forEach((item, index) => {
      matrix.compose(item.position, item.rotation, item.scale)
      ref.current?.setMatrixAt(index, matrix)
    })
    ref.current.instanceMatrix.needsUpdate = true
  }, [data])
  const isGlass = color === '#344755'
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: isGlass ? 0.3 : 0.85, metalness: isGlass ? 0.45 : 0.02 }), [color, isGlass])
  useEffect(() => () => mat.dispose(), [mat])
  if (!data.length) return null
  return <instancedMesh ref={ref} args={[BOX, mat, data.length]} frustumCulled={false} />
}

function Buildings({ buildings, visible }: { buildings: Building[]; visible: boolean }) {
  const geometryData = useMemo(() => buildBuildingGeometry(buildings), [buildings])
  const styleMaterials = useMemo(() => {
    const map = {} as Record<StyleKey, { tex: THREE.CanvasTexture; mats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] }>
    for (const style of Object.keys(BUILDING_STYLES) as StyleKey[]) {
      const spec = BUILDING_STYLES[style]
      const tex = createFacadeTexture(spec)
      const roofMat = new THREE.MeshStandardMaterial({ color: spec.roofColor, roughness: 0.92, metalness: 0.04 })
      const wallMat = new THREE.MeshStandardMaterial({
        map: tex,
        vertexColors: true,
        roughness: spec.roughness,
        metalness: spec.metalness,
      })
      map[style] = { tex, mats: [roofMat, wallMat] }
    }
    return map
  }, [])

  useEffect(() => () => {
    geometryData.mergedByStyle.forEach(item => item.geometry.dispose())
  }, [geometryData])

  useEffect(() => () => {
    Object.values(styleMaterials).forEach(({ tex, mats }) => {
      tex.dispose()
      mats[0].dispose()
      mats[1].dispose()
    })
  }, [styleMaterials])

  if (!visible) return null
  return (
    <group name="osm-procedural-buildings">
      {geometryData.mergedByStyle.map(({ style, geometry }) =>
        geometry.attributes.position?.count ? (
          <mesh
            key={style}
            geometry={geometry}
            material={styleMaterials[style].mats}
            castShadow
            receiveShadow
          />
        ) : null,
      )}
      <MakeInstances data={geometryData.tankData} color="#64748b" />
    </group>
  )
}

function MakeInstances({ data, color }: { data: MatrixData[]; color: string }) {
  return <Instances data={data} color={color} />
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#555e68'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % size
    const y = (i * 41) % size
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'
    ctx.fillRect(x, y, 2, 2)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1 / 6, 1 / 6)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function Roads({ features, visible }: { features: any[]; visible: boolean }) {
  const geometry = useMemo(() => makeRoadGeometry(features), [features])
  const asphaltTex = useMemo(() => createAsphaltTexture(), [])
  useEffect(() => () => {
    Object.values(geometry).forEach(item => item.dispose())
    asphaltTex.dispose()
  }, [geometry, asphaltTex])
  if (!visible) return null
  return (
    <group name="osm-road-ribbons">
      <mesh geometry={geometry.ballast} receiveShadow><meshStandardMaterial color="#a69f91" roughness={0.92} /></mesh>
      <mesh geometry={geometry.asphalt} receiveShadow><meshStandardMaterial map={asphaltTex} color="#636d78" roughness={0.78} metalness={0.04} /></mesh>
      <mesh geometry={geometry.footpath} receiveShadow><meshStandardMaterial color="#e2e8f0" roughness={0.85} /></mesh>
      <mesh geometry={geometry.markings}><meshStandardMaterial color="#ffffff" roughness={0.55} emissive="#e2e8f0" emissiveIntensity={0.25} /></mesh>
      <mesh geometry={geometry.rails}><meshStandardMaterial color="#7b8794" metalness={0.65} roughness={0.35} /></mesh>
    </group>
  )
}

function Ground({ features, visible }: { features: any[]; visible: boolean }) {
  const areas = useMemo(() => {
    const green: THREE.BufferGeometry[] = []
    const built: THREE.BufferGeometry[] = []
    for (const feature of features) {
      const props = feature.properties ?? {}
      const tag = String(props.leisure ?? props.landuse ?? props.natural ?? '')
      if (!['park', 'garden', 'grass', 'recreation_ground', 'forest', 'wood', 'playground', 'cemetery'].includes(tag)) continue
      for (const rings of polygons(feature)) {
        const shape = makeShape(rings)
        if (!shape) continue
        const geometry = new THREE.ShapeGeometry(shape)
        geometry.rotateX(-Math.PI / 2)
        if (tag === 'park' || tag === 'garden' || tag === 'grass' || tag === 'recreation_ground' || tag === 'forest' || tag === 'wood') green.push(geometry)
        else built.push(geometry)
      }
    }
    return {
      green: (green.length ? mergeGeometries(green, false) : null) ?? new THREE.BufferGeometry(),
      built: (built.length ? mergeGeometries(built, false) : null) ?? new THREE.BufferGeometry(),
    }
  }, [features])
  useEffect(() => () => { areas.green.dispose(); areas.built.dispose() }, [areas])
  return (
    <group name="city-ground">
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.45, 0]} receiveShadow renderOrder={-3}>
        <planeGeometry args={[2200, 2200]} />
        <meshStandardMaterial color="#d4cdbf" roughness={0.95} />
      </mesh>
      {visible && areas.green.attributes.position?.count ? (
        <mesh geometry={areas.green} position={[0, 0.005, 0]} receiveShadow>
          <meshStandardMaterial color="#869779" roughness={1} />
        </mesh>
      ) : null}
      {visible && areas.built.attributes.position?.count ? (
        <mesh geometry={areas.built} position={[0, 0.012, 0]}>
          <meshStandardMaterial color="#b4ab99" roughness={1} />
        </mesh>
      ) : null}
    </group>
  )
}

function Trees({ features, visible }: { features: any[]; visible: boolean }) {
  const trees = useMemo(() => features
    .filter(feature => feature.geometry?.type === 'Point' && feature.properties?.natural === 'tree')
    .map(feature => project(feature.geometry.coordinates[0], feature.geometry.coordinates[1]))
    .filter(([x, z]) => Math.hypot(x, z) < 1450), [features])
  const trunks = useRef<THREE.InstancedMesh>(null)
  const crowns = useRef<THREE.InstancedMesh>(null)
  const trunkGeometry = useMemo(() => {
    const geometry = new THREE.CylinderGeometry(0.22, 0.36, 4.2, 5)
    geometry.translate(0, 2.1, 0)
    return geometry
  }, [])
  const crownGeometry = useMemo(() => new THREE.IcosahedronGeometry(2.5, 0), [])
  const trunkMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: '#584637', roughness: 1 }), [])
  const crownMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: '#55724a', roughness: 0.96, flatShading: true }), [])
  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    trees.forEach(([x, z], index) => {
      const size = 0.75 + (index % 7) * 0.08
      position.set(x, 0, z)
      scale.setScalar(size)
      matrix.compose(position, quaternion, scale)
      trunks.current?.setMatrixAt(index, matrix)
      position.y = 4.2
      matrix.compose(position, quaternion, scale)
      crowns.current?.setMatrixAt(index, matrix)
    })
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true
    if (crowns.current) crowns.current.instanceMatrix.needsUpdate = true
  }, [trees])
  useEffect(() => () => {
    trunkGeometry.dispose()
    crownGeometry.dispose()
    trunkMaterial.dispose()
    crownMaterial.dispose()
  }, [trunkGeometry, crownGeometry, trunkMaterial, crownMaterial])
  if (!visible || !trees.length) return null
  return (
    <group name="osm-tree-instances">
      <instancedMesh ref={trunks} args={[trunkGeometry, trunkMaterial, trees.length]} frustumCulled={false} />
      <instancedMesh ref={crowns} args={[crownGeometry, crownMaterial, trees.length]} frustumCulled={false} />
    </group>
  )
}

type DomLabelProps = {
  position: [number, number, number]
  text: string
  className: string
  distanceFactor?: number
  maxDistance?: number
  onClick?: () => void
}

const LABEL_TMP = new THREE.Vector3()

function DomLabel({ position, text, className, distanceFactor = 140, maxDistance = 1200, onClick }: DomLabelProps) {
  const { camera, gl } = useThree()
  const outer = useRef<HTMLDivElement | null>(null)
  const inner = useRef<HTMLButtonElement | null>(null)
  const world = useRef(new THREE.Vector3(...position))

  useEffect(() => {
    world.current.set(position[0], position[1], position[2])
  }, [position])

  useEffect(() => {
    const parent = gl.domElement.parentElement
    if (!parent) return
    const o = document.createElement('div')
    o.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;will-change:transform;display:none;'
    const i = document.createElement('button')
    i.type = 'button'
    i.style.cssText = 'transform-origin:50% 50%;pointer-events:auto;cursor:pointer;'
    o.appendChild(i)
    parent.appendChild(o)
    outer.current = o
    inner.current = i
    return () => {
      o.remove()
      outer.current = null
      inner.current = null
    }
  }, [gl])

  useEffect(() => {
    const i = inner.current
    if (!i) return
    i.className = className
    i.textContent = text
    i.onclick = (e) => {
      e.stopPropagation()
      onClick?.()
    }
  }, [text, className, onClick])

  useFrame(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    LABEL_TMP.copy(world.current).project(camera)
    if (LABEL_TMP.z > 1 || LABEL_TMP.z < -1) {
      o.style.display = 'none'
      return
    }
    const dist = camera.position.distanceTo(world.current)
    if (dist > maxDistance) {
      o.style.display = 'none'
      return
    }
    const w = gl.domElement.clientWidth
    const h = gl.domElement.clientHeight
    const x = (LABEL_TMP.x * 0.5 + 0.5) * w
    const y = (-LABEL_TMP.y * 0.5 + 0.5) * h
    let scale = 1
    if (camera instanceof THREE.PerspectiveCamera) {
      scale = Math.max(0.55, Math.min(1.25, distanceFactor / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(dist, 1))))
    }
    o.style.display = 'block'
    o.style.zIndex = String(Math.max(1, Math.min(19, Math.round(10 - LABEL_TMP.z * 9))))
    o.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`
    i.style.transform = `scale(${scale})`
  })

  return null
}

function Landmarks({ destinations, layers, selected, onSelect }: {
  destinations: Destination[]
  layers: LayersState
  selected: Destination | null
  onSelect: (dest: Destination) => void
}) {
  const visibleItems = useMemo(() => {
    const stations = destinations.filter(d => d.kind === 'station')
    const landmarks = destinations.filter(d => d.kind === 'landmark').slice(0, 35)
    const buildings = destinations.filter(d => d.kind === 'building').slice(0, 120)
    const combined = [...stations, ...landmarks, ...buildings]
    if (selected && selected.kind !== 'stadium' && !combined.some(d => d.id === selected.id)) {
      combined.push(selected)
    }
    return combined
  }, [destinations, selected])

  if (!layers.labels) return null
  return (
    <group>
      {visibleItems.map(dest => {
        const [x, z] = project(dest.lon, dest.lat)
        const isStation = dest.kind === 'station'
        const isBuilding = dest.kind === 'building'
        const active = selected?.id === dest.id
        const y = (dest.height ?? (isStation ? 8 : 14)) + 4.5
        return (
          <group key={dest.id} position={[x, 0, z]}>
            {!isBuilding && (
              <mesh position={[0, 2.2, 0]}>
                <cylinderGeometry args={[active ? 2.8 : 1.7, active ? 2.8 : 1.7, 0.7, 16]} />
                <meshStandardMaterial
                  color={active ? '#fbbf24' : isStation ? '#38bdf8' : '#f472b6'}
                  emissive={active ? '#8a5700' : '#15364c'}
                  emissiveIntensity={0.35}
                />
              </mesh>
            )}
            <DomLabel
              position={[x, y, z]}
              text={dest.name}
              distanceFactor={isBuilding ? 115 : 145}
              maxDistance={active ? 2400 : isBuilding ? 620 : 1400}
              className={`map-label ${isBuilding ? 'building-label' : ''} ${isStation ? 'station-label' : ''} ${active ? 'selected' : ''}`}
              onClick={() => onSelect(dest)}
            />
          </group>
        )
      })}
    </group>
  )
}

function RouteRibbon({ route }: { route: [number, number][] }) {
  const segments = useMemo(() => {
    const pts = route.map(([lon, lat]) => project(lon, lat))
    const segs: { midX: number; midZ: number; length: number; angle: number; key: string }[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const length = Math.hypot(dx, dz)
      if (length < 0.2) continue
      segs.push({
        key: `seg-${i}`,
        midX: (a[0] + b[0]) / 2,
        midZ: (a[1] + b[1]) / 2,
        length,
        angle: Math.atan2(dx, dz),
      })
    }
    return { pts, segs }
  }, [route])

  if (segments.pts.length < 2) return null
  const start = segments.pts[0]
  const end = segments.pts[segments.pts.length - 1]
  return (
    <group name="gps-walking-route">
      {segments.segs.map(seg => (
        <group key={seg.key} position={[seg.midX, 0, seg.midZ]} rotation={[0, seg.angle, 0]}>
          {/* Dark outer border for crisp contrast against roads & satellite */}
          <mesh position={[0, 0.42, 0]} renderOrder={8}>
            <boxGeometry args={[4.4, 0.16, seg.length + 1.8]} />
            <meshStandardMaterial color="#0c4a6e" roughness={0.5} />
          </mesh>
          {/* Bright electric cyan-blue core GPS line */}
          <mesh position={[0, 0.56, 0]} renderOrder={9}>
            <boxGeometry args={[2.6, 0.22, seg.length + 1.4]} />
            <meshStandardMaterial
              color="#00d4ff"
              emissive="#0284c7"
              emissiveIntensity={0.95}
              roughness={0.25}
            />
          </mesh>
        </group>
      ))}
      <mesh position={[start[0], 2.2, start[1]]}>
        <cylinderGeometry args={[2.4, 2.4, 1.4, 20]} />
        <meshStandardMaterial color="#22c55e" emissive="#15803d" emissiveIntensity={0.8} />
      </mesh>
      <DomLabel position={[start[0], 7.8, start[1]]} text="START" className="map-label route-start-label" distanceFactor={135} maxDistance={2500} />
      <mesh position={[end[0], 2.6, end[1]]}>
        <cylinderGeometry args={[2.8, 2.8, 1.6, 20]} />
        <meshStandardMaterial color="#ef4444" emissive="#b91c1c" emissiveIntensity={0.8} />
      </mesh>
      <DomLabel position={[end[0], 8.8, end[1]]} text="DESTINATION" className="map-label route-end-label" distanceFactor={135} maxDistance={2500} />
    </group>
  )
}

function PlayerMarker({ gps }: { gps: GpsFix | null }) {
  if (!gps) return null
  const [x, z] = project(gps.lon, gps.lat)
  return <group position={[x, 1.5, z]}><mesh><sphereGeometry args={[3, 24, 16]} /><meshStandardMaterial color="#1ca8ee" emissive="#0b6194" emissiveIntensity={0.6} /></mesh><mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[7, 9, 28]} /><meshBasicMaterial color="#6ed4ff" side={THREE.DoubleSide} transparent opacity={0.9} /></mesh></group>
}

function StreetMovement({ active, obstacles }: { active: boolean; obstacles: Building[] }) {
  const keys = useRef(new Set<string>())
  const touchMove = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const velY = useRef(0)
  const grounded = useRef(true)

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      keys.current.add(event.code)
      if (event.code === 'Space' && active && grounded.current) {
        velY.current = 7.5
        grounded.current = false
      }
    }
    const up = (event: KeyboardEvent) => keys.current.delete(event.code)
    const onTouchMove = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number }>).detail
      if (d) touchMove.current = d
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('twin-touch-move', onTouchMove)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('twin-touch-move', onTouchMove)
    }
  }, [active])

  const { camera } = useThree()
  useEffect(() => {
    const onTouchLook = (e: Event) => {
      if (!active) return
      const d = (e as CustomEvent<{ dx: number; dy: number }>).detail
      if (!d) return
      const euler = new THREE.Euler(0, 0, 0, 'YXZ').setFromQuaternion(camera.quaternion)
      euler.y -= d.dx * 0.0045
      euler.x = Math.max(-1.2, Math.min(1.2, euler.x - d.dy * 0.004))
      camera.quaternion.setFromEuler(euler)
    }
    window.addEventListener('twin-touch-look', onTouchLook)
    return () => window.removeEventListener('twin-touch-look', onTouchLook)
  }, [active, camera])

  useFrame(({ camera: cam }, delta) => {
    if (!active) return
    const dt = Math.min(delta, 0.05)

    const floorY = getStadiumFloorHeight(cam.position.x, cam.position.z)
    const targetEyeY = floorY + 1.7

    // Vertical jump & gravity landing on stadium rows or ground
    if (!grounded.current || cam.position.y > targetEyeY + 0.02) {
      velY.current -= 20 * dt
      let nextY = cam.position.y + velY.current * dt
      if (nextY <= targetEyeY) {
        nextY = targetEyeY
        velY.current = 0
        grounded.current = true
      }
      cam.position.y = nextY
    } else {
      cam.position.y = THREE.MathUtils.lerp(cam.position.y, targetEyeY, 0.25)
    }

    const forward = new THREE.Vector3()
    cam.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, Y_AXIS).normalize()
    const move = new THREE.Vector3()
    const pressed = keys.current
    if (pressed.has('KeyW') || pressed.has('ArrowUp')) move.add(forward)
    if (pressed.has('KeyS') || pressed.has('ArrowDown')) move.sub(forward)
    if (pressed.has('KeyD') || pressed.has('ArrowRight')) move.add(right)
    if (pressed.has('KeyA') || pressed.has('ArrowLeft')) move.sub(right)
    if (Math.abs(touchMove.current.y) > 0.05) move.addScaledVector(forward, touchMove.current.y)
    if (Math.abs(touchMove.current.x) > 0.05) move.addScaledVector(right, touchMove.current.x)
    if (!move.lengthSq()) return
    const sprint = pressed.has('ShiftLeft') || pressed.has('ShiftRight')
    move.normalize().multiplyScalar((sprint ? 40 : 18) * dt)
    const nextX = cam.position.x + move.x
    const nextZ = cam.position.z + move.z
    if (Math.abs(nextX) > 1480 || Math.abs(nextZ) > 1480) return
    const collides = obstacles.some(building => {
      const { minX, maxX, minZ, maxZ } = building.bounds
      if (nextX < minX - 1.2 || nextX > maxX + 1.2 || nextZ < minZ - 1.2 || nextZ > maxZ + 1.2) return false
      let inside = false
      for (let i = 0, j = building.polygon.length - 1; i < building.polygon.length; j = i++) {
        const [xi, zi] = building.polygon[i]
        const [xj, zj] = building.polygon[j]
        if ((zi > nextZ) !== (zj > nextZ) && nextX < (xj - xi) * (nextZ - zi) / (zj - zi) + xi) inside = !inside
        const dx = xj - xi, dz = zj - zi
        const lengthSq = dx * dx + dz * dz
        const t = lengthSq ? Math.max(0, Math.min(1, ((nextX - xi) * dx + (nextZ - zi) * dz) / lengthSq)) : 0
        if (Math.hypot(nextX - (xi + t * dx), nextZ - (zi + t * dz)) < 1.2) return true
      }
      return inside
    })
    if (!collides) {
      const nextFloor = getStadiumFloorHeight(nextX, nextZ)
      const nextEye = grounded.current ? nextFloor + 1.7 : Math.max(cam.position.y, nextFloor + 1.7)
      cam.position.set(nextX, nextEye, nextZ)
    }
  })
  return null
}

export { Buildings, DomLabel, Ground, Landmarks, PlayerMarker, Roads, RouteRibbon, StreetMovement, Trees, extractBuildings }
