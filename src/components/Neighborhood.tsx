import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as THREE from 'three'
import { project, STADIUM } from '../geo'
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
      if (Math.hypot(center[0], center[1]) > 1550) continue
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

function buildBuildingGeometry(buildings: Building[]) {
  const geometries: THREE.BufferGeometry[] = []
  const frameData: MatrixData[] = []
  const glassData: MatrixData[] = []
  const slabData: MatrixData[] = []
  const balconyData: MatrixData[] = []
  const tankData: MatrixData[] = []
  const palette = ['#e1d8c8', '#d2cbc0', '#c8c6bd', '#e4dfd4', '#b9c1c2', '#d0c3b4', '#d7d0c2']
  for (const building of buildings) {
    const featureShape = makeShape([building.polygon.map(([x, z]) => [
      STADIUM.lon + x / (111320 * Math.cos(STADIUM.lat * Math.PI / 180)),
      STADIUM.lat + z / 111320,
    ])])
    if (!featureShape) continue
    const geometry = new THREE.ExtrudeGeometry(featureShape, { depth: building.height, bevelEnabled: false, curveSegments: 1 })
    geometry.rotateX(-Math.PI / 2)
    const color = new THREE.Color(palette[deterministicHash(building.id) % palette.length])
    const colors = new Float32Array(geometry.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = color.r
      colors[i + 1] = color.g
      colors[i + 2] = color.b
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometries.push(geometry)

    const ring = building.polygon
    const floors = Math.min(building.levels, 12)
    let longestEdge = -1
    let longestLength = 0
    let edgeBase = [0, 0]
    let edgeVector = [0, 0]
    let edgeNormal = [0, 0]
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const dx = b[0] - a[0], dz = b[1] - a[1]
      const length = Math.hypot(dx, dz)
      if (length > longestLength) {
        longestEdge = i
        longestLength = length
        edgeBase = a
        edgeVector = [dx / (length || 1), dz / (length || 1)]
        edgeNormal = [edgeVector[1], -edgeVector[0]]
      }
      if (length < 7) continue
      const yaw = Math.atan2(-dz, dx)
      const normal = [dz / length, -dx / length]
      const windows = Math.min(16, Math.floor(length / 4.4))
      for (let floor = 0; floor < floors; floor++) {
        const baseY = floor * 3.2 + 0.6
        if (floor > 0) {
          slabData.push({
            position: new THREE.Vector3((a[0] + b[0]) / 2 + normal[0] * 0.1, baseY, (a[1] + b[1]) / 2 + normal[1] * 0.1),
            rotation: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw),
            scale: new THREE.Vector3(length, 0.14, 0.28),
          })
        }
        for (let col = 0; col < windows; col++) {
          const along = (col + 0.5) * length / windows
          const position = new THREE.Vector3(a[0] + dx * along / length + normal[0] * 0.11, baseY + 1.5, a[1] + dz * along / length + normal[1] * 0.11)
          const rotation = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw)
          frameData.push({ position, rotation, scale: new THREE.Vector3(1.62, 1.48, 0.18) })
          glassData.push({ position: position.clone().add(new THREE.Vector3(normal[0] * 0.1, 0, normal[1] * 0.1)), rotation, scale: new THREE.Vector3(1.29, 1.16, 0.1) })
          if (i === longestEdge && building.levels > 3 && floor > 0 && col % 3 === 1) {
            balconyData.push({ position: position.clone().add(new THREE.Vector3(normal[0] * 0.55, -0.75, normal[1] * 0.55)), rotation, scale: new THREE.Vector3(2.5, 0.16, 1.15) })
          }
        }
      }
    }
    if (longestLength > 10 && floors >= 3) {
      const [x, z] = edgeBase
      const [dx, dz] = edgeVector
      const [nx, nz] = edgeNormal
      const along = longestLength * 0.5
      const yaw = Math.atan2(-dz, dx)
      const position = new THREE.Vector3(x + dx * along + nx * 0.14, building.height + 0.7, z + dz * along + nz * 0.14)
      tankData.push({ position, rotation: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw), scale: new THREE.Vector3(2.6, 1.8, 2.6) })
    }
  }
  const merged = (geometries.length ? mergeGeometries(geometries, false) : null) ?? new THREE.BufferGeometry()
  geometries.forEach(geometry => geometry.dispose())
  return { merged, frameData, glassData, slabData, balconyData, tankData }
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
        const points = coordinates.map(([lon, lat]) => project(lon, lat) as [number, number])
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
      const points = coordinates.map(([lon, lat]) => project(lon, lat) as [number, number])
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
  return <instancedMesh ref={ref} args={[BOX, mat, data.length]} castShadow receiveShadow frustumCulled={false} />
}

function Buildings({ buildings, visible }: { buildings: Building[]; visible: boolean }) {
  const geometryData = useMemo(() => buildBuildingGeometry(buildings), [buildings])
  useEffect(() => () => geometryData.merged.dispose(), [geometryData])
  if (!visible) return null
  return (
    <group name="osm-procedural-buildings">
      {geometryData.merged.attributes.position?.count ? (
        <mesh geometry={geometryData.merged} castShadow receiveShadow>
          <meshStandardMaterial vertexColors roughness={0.88} />
        </mesh>
      ) : null}
      <MakeInstances data={geometryData.frameData} color="#c5beb1" />
      <MakeInstances data={geometryData.glassData} color="#344755" />
      <MakeInstances data={geometryData.slabData} color="#d1c9bb" />
      <MakeInstances data={geometryData.balconyData} color="#aaa69d" />
      <MakeInstances data={geometryData.tankData} color="#807c73" />
    </group>
  )
}

function MakeInstances({ data, color }: { data: MatrixData[]; color: string }) {
  return <Instances data={data} color={color} />
}

function Roads({ features, visible }: { features: any[]; visible: boolean }) {
  const geometry = useMemo(() => makeRoadGeometry(features), [features])
  useEffect(() => () => Object.values(geometry).forEach(item => item.dispose()), [geometry])
  if (!visible) return null
  return (
    <group name="osm-road-ribbons">
      <mesh geometry={geometry.ballast} receiveShadow><meshStandardMaterial color="#a6a399" roughness={0.95} /></mesh>
      <mesh geometry={geometry.asphalt} receiveShadow><meshStandardMaterial color="#4d535b" roughness={0.92} /></mesh>
      <mesh geometry={geometry.footpath} receiveShadow><meshStandardMaterial color="#c6c1b6" roughness={0.95} /></mesh>
      <mesh geometry={geometry.markings}><meshStandardMaterial color="#e8e2cd" roughness={0.8} /></mesh>
      <mesh geometry={geometry.rails}><meshStandardMaterial color="#555c62" metalness={0.55} roughness={0.48} /></mesh>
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
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.32, 0]} receiveShadow>
        <planeGeometry args={[3400, 3400]} />
        <meshStandardMaterial color="#c9c4b8" roughness={1} />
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
    const geometry = new THREE.CylinderGeometry(0.22, 0.36, 4.2, 7)
    geometry.translate(0, 2.1, 0)
    return geometry
  }, [])
  const crownGeometry = useMemo(() => new THREE.IcosahedronGeometry(2.5, 1), [])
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
      <instancedMesh ref={trunks} args={[trunkGeometry, trunkMaterial, trees.length]} castShadow frustumCulled={false} />
      <instancedMesh ref={crowns} args={[crownGeometry, crownMaterial, trees.length]} castShadow receiveShadow frustumCulled={false} />
    </group>
  )
}

type DomLabelProps = {
  position: [number, number, number]
  text: string
  className: string
  distanceFactor?: number
  onClick?: () => void
}

const LABEL_TMP = new THREE.Vector3()

function DomLabel({ position, text, className, distanceFactor = 140, onClick }: DomLabelProps) {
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
    if (dist > 1400) {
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
    const stations = destinations.filter(d => d.kind === 'station').slice(0, 12)
    const landmarks = destinations.filter(d => d.kind === 'landmark').slice(0, 22)
    const buildings = destinations.filter(d => d.kind === 'building').slice(0, 40)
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
              distanceFactor={isBuilding ? 125 : 145}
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
  const points = route.map(([lon, lat]) => {
    const [x, z] = project(lon, lat)
    return new THREE.Vector3(x, 0.85, z)
  })
  if (points.length < 2) return null
  return (
    <group>
      <Line points={points} color="#38bdf8" lineWidth={6} depthTest={false} />
      <mesh position={points[0]}>
        <sphereGeometry args={[2.2, 16, 12]} />
        <meshStandardMaterial color="#22c55e" emissive="#15803d" emissiveIntensity={0.5} />
      </mesh>
      <mesh position={points[points.length - 1]}>
        <sphereGeometry args={[2.8, 20, 16]} />
        <meshStandardMaterial color="#ef4444" emissive="#b91c1c" emissiveIntensity={0.5} />
      </mesh>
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
  useEffect(() => {
    const down = (event: KeyboardEvent) => keys.current.add(event.code)
    const up = (event: KeyboardEvent) => keys.current.delete(event.code)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])
  useFrame(({ camera }, delta) => {
    if (!active) return
    const forward = new THREE.Vector3()
    camera.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, Y_AXIS).normalize()
    const move = new THREE.Vector3()
    const pressed = keys.current
    if (pressed.has('KeyW') || pressed.has('ArrowUp')) move.add(forward)
    if (pressed.has('KeyS') || pressed.has('ArrowDown')) move.sub(forward)
    if (pressed.has('KeyD') || pressed.has('ArrowRight')) move.sub(right)
    if (pressed.has('KeyA') || pressed.has('ArrowLeft')) move.add(right)
    if (!move.lengthSq()) return
    move.normalize().multiplyScalar((pressed.has('ShiftLeft') ? 12 : 5) * Math.min(delta, 0.05))
    const nextX = camera.position.x + move.x
    const nextZ = camera.position.z + move.z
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
    if (!collides) camera.position.set(nextX, 1.7, nextZ)
  })
  return null
}

export { Buildings, Ground, Landmarks, PlayerMarker, Roads, RouteRibbon, StreetMovement, Trees, extractBuildings }
