import { memo, Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, PointerLockControls, Sky, useGLTF, useProgress } from '@react-three/drei'
import * as THREE from 'three'
import {
  Buildings,
  DomLabel,
  Ground,
  Landmarks,
  PlayerMarker,
  Roads,
  RouteRibbon,
  StreetMovement,
  Trees,
  extractBuildings,
} from './Neighborhood'
import { SatelliteSurround } from './SatelliteSurround'
import { useStadiumStandLabels } from './WankhedeStadiumInterior'
import { project, unproject } from '../geo'
import type { Destination, GpsFix, LayersState, ViewMode } from '../types'

type Props = {
  geojson: any
  destinations: Destination[]
  mode: ViewMode
  selected: Destination | null
  route: [number, number][] | null
  gps: GpsFix | null
  layers: LayersState
  cameraAction: { kind: 'zoomIn' | 'zoomOut' | 'reset'; id: number } | null
  walkTarget: { lon: number; lat: number; id: number } | null
  onSelectDestination: (dest: Destination) => void
}

function StadiumModel({ visible }: { visible: boolean }) {
  const { scene } = useGLTF('/models/wankhede_stadium.glb')
  const clone = useMemo(() => {
    const object = scene.clone(true)
    object.traverse(item => {
      if (item instanceof THREE.Mesh) {
        item.castShadow = true
        item.receiveShadow = true
      }
    })
    return object
  }, [scene])
  if (!visible) return null
  return (
    <group>
      <primitive object={clone} position={[5, 0, 39]} scale={[0.96, 1.12, 1.28]} />
      {/* Grand stadium plaza apron */}
      <mesh position={[5, 0.03, 39]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[80, 98, 48]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.82} />
      </mesh>
      {/* Stadium floodlight glow */}
      <pointLight position={[5, 72, 39]} intensity={2.2} distance={260} color="#fff7ed" />
    </group>
  )
}

function SelectedPin({ selected }: { selected: Destination | null }) {
  if (!selected) return null
  const [x, z] = project(selected.lon, selected.lat)
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 2, 0]}>
        <cylinderGeometry args={[2.2, 2.2, 0.7, 20]} />
        <meshStandardMaterial color="#fbbf24" emissive="#854d0e" emissiveIntensity={0.55} />
      </mesh>
      <Html position={[0, (selected.height ?? 14) + 8, 0]} center distanceFactor={115} zIndexRange={[10, 0]}>
        <span className="map-label selected">{selected.name}</span>
      </Html>
    </group>
  )
}

function StadiumLabel({
  visible,
  destinations,
  onSelect,
}: {
  visible: boolean
  destinations: Destination[]
  onSelect: (dest: Destination) => void
}) {
  const standLabels = useStadiumStandLabels()
  const stadiumDest = useMemo(() => destinations.find(d => d.kind === 'stadium') ?? null, [destinations])
  if (!visible) return null
  return (
    <group>
      <Html position={[5, 64, 39]} center distanceFactor={165} zIndexRange={[8, 0]}>
        <button type="button" className="map-label stadium-label" onClick={() => stadiumDest && onSelect(stadiumDest)}>
          WANKHEDE STADIUM
        </button>
      </Html>
      {standLabels.map(sec => (
        <DomLabel
          key={sec.id}
          position={sec.position}
          text={sec.gate ? `${sec.gate} · ${sec.stand}` : sec.stand}
          distanceFactor={110}
          maxDistance={680}
          className="map-label stand-label"
          onClick={() => {
            const dest = destinations.find(d => d.id === sec.id)
            if (dest) onSelect(dest)
          }}
        />
      ))}
    </group>
  )
}

const DIR_TMP = new THREE.Vector3()

function CameraRig({
  mode,
  selected,
  route,
  cameraAction,
  walkTarget,
}: {
  mode: ViewMode
  selected: Destination | null
  route: [number, number][] | null
  cameraAction: Props['cameraAction']
  walkTarget: Props['walkTarget']
}) {
  const { camera } = useThree()
  const controls = useRef<any>(null)
  const target = useRef(new THREE.Vector3(0, 8, 0))
  const cameraGoal = useRef(new THREE.Vector3(390, 590, 540))
  const flying = useRef(false)
  const lastHeading = useRef(0)
  const lastPos = useRef<[number, number]>([0, 0])
  const lastEmit = useRef(0)
  const destination = selected ? project(selected.lon, selected.lat) : [0, 0]

  useEffect(() => {
    if (mode === 'street') {
      if (walkTarget) {
        const [wx, wz] = project(walkTarget.lon, walkTarget.lat)
        camera.position.set(wx + 24, 1.7, wz + 24)
        camera.lookAt(wx, 4, wz)
      } else {
        camera.position.set(145, 1.7, 190)
        camera.lookAt(8, 8, 39)
      }
      flying.current = false
      return
    }
    const [x, z] = destination
    target.current.set(x, selected ? 8 : 10, z)
    cameraGoal.current.set(x + 320, 480, z + 440)
    flying.current = true
  }, [mode, selected, walkTarget, camera])

  useEffect(() => {
    if (mode !== 'aerial' || !route || route.length < 2) return
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const [lon, lat] of route) {
      const [x, z] = project(lon, lat)
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    const cx = (minX + maxX) / 2
    const cz = (minZ + maxZ) / 2
    const span = Math.max(220, Math.hypot(maxX - minX, maxZ - minZ))
    target.current.set(cx, 6, cz)
    cameraGoal.current.set(cx + span * 0.55, span * 0.95, cz + span * 0.72)
    flying.current = true
  }, [route, mode])

  useEffect(() => {
    const orbit = controls.current
    if (!orbit || !cameraAction) return
    if (cameraAction.kind === 'reset') {
      target.current.set(0, 10, 0)
      cameraGoal.current.set(390, 590, 540)
      flying.current = true
    } else if (cameraAction.kind === 'zoomIn') {
      orbit.dollyIn(1.25)
      flying.current = false
    } else {
      orbit.dollyOut(1.25)
      flying.current = false
    }
    orbit.update()
  }, [cameraAction, camera])

  useFrame((state, delta) => {
    const now = state.clock.elapsedTime
    if (now - lastEmit.current > 0.12) {
      lastEmit.current = now
      camera.getWorldDirection(DIR_TMP)
      const heading = ((Math.atan2(DIR_TMP.x, -DIR_TMP.z) * 180) / Math.PI + 360) % 360
      const posX = mode === 'street' ? camera.position.x : (controls.current?.target?.x ?? 0)
      const posZ = mode === 'street' ? camera.position.z : (controls.current?.target?.z ?? 0)
      if (Math.abs(heading - lastHeading.current) > 2 || Math.hypot(posX - lastPos.current[0], posZ - lastPos.current[1]) > 4) {
        lastHeading.current = Math.round(heading)
        lastPos.current = [posX, posZ]
        const [lon, lat] = unproject(posX, posZ)
        window.dispatchEvent(new CustomEvent('twin-camera', { detail: { heading: lastHeading.current, lon, lat } }))
      }
    }

    if (!controls.current || mode !== 'aerial' || !flying.current) return
    const alpha = 1 - Math.exp(-delta * 2.6)
    controls.current.target.lerp(target.current, alpha)
    camera.position.lerp(cameraGoal.current, alpha)
    if (camera.position.distanceTo(cameraGoal.current) < 0.8 && controls.current.target.distanceTo(target.current) < 0.8) {
      flying.current = false
    }
    controls.current.update()
  })

  return (
    <>
      <OrbitControls
        ref={controls}
        enabled={mode === 'aerial'}
        enableDamping
        dampingFactor={0.07}
        enableRotate
        enablePan
        enableZoom
        minDistance={38}
        maxDistance={1900}
        minPolarAngle={0.04}
        maxPolarAngle={Math.PI / 2.03}
        target={[0, 10, 0]}
        onStart={() => { flying.current = false }}
        mouseButtons={{
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        }}
      />
      <PointerLockControls enabled={mode === 'street'} selector="#root canvas" />
    </>
  )
}

function StreetLookHint({ mode }: { mode: ViewMode }) {
  if (mode !== 'street') return null
  return (
    <Html position={[145, 3.2, 190]} center distanceFactor={12} zIndexRange={[1, 0]}>
      <div className="street-start">Click the scene to look around</div>
    </Html>
  )
}

function AssetLoader() {
  const { active, progress } = useProgress()
  if (!active) return null
  return (
    <Html fullscreen>
      <div className="asset-loader">
        <strong>LOADING WANKHEDE 3D</strong>
        <div><i style={{ width: `${Math.round(progress)}%` }} /></div>
        <small>Loading stadium and map assets · {Math.round(progress)}%</small>
      </div>
    </Html>
  )
}

export default memo(function TwinScene(props: Props) {
  const features = props.geojson?.features ?? []
  const buildings = useMemo(() => extractBuildings(features), [features])
  const stadiumDest = useMemo(
    () => props.destinations.find(d => d.kind === 'stadium') ?? null,
    [props.destinations],
  )

  return (
    <Canvas
      shadows
      dpr={[1, 1.2]}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.12 }}
      camera={{ position: [390, 590, 540], fov: 44, near: 0.5, far: 4500 }}
      onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFSoftShadowMap }}
    >
      <color attach="background" args={['#b8d4e8']} />
      <fog attach="fog" args={['#d8e6f0', 1200, 3400]} />
      <Sky sunPosition={[140, 110, 220]} turbidity={3.5} rayleigh={0.7} mieCoefficient={0.003} />
      <ambientLight intensity={0.78} />
      <hemisphereLight args={['#ffffff', '#b8a98a', 1.05]} />
      <directionalLight
        position={[140, 260, 220]}
        intensity={2.35}
        color="#fff6e0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.05}
        shadow-camera-left={-750}
        shadow-camera-right={750}
        shadow-camera-top={750}
        shadow-camera-bottom={-750}
        shadow-camera-near={50}
        shadow-camera-far={1400}
      />
      <directionalLight position={[-180, 140, -140]} intensity={0.75} color="#dbeafe" />
      <Suspense fallback={null}>
        <AssetLoader />
        <Ground features={features} visible={props.layers.green} />
        <SatelliteSurround visible={props.layers.satellite} />
        <Roads features={features} visible={props.layers.roads} />
        <Buildings buildings={buildings} visible={props.layers.buildings} />
        <Trees features={features} visible={props.layers.green} />
        <StadiumModel visible />
        <StadiumLabel
          visible={props.layers.labels}
          destinations={props.destinations}
          onSelect={props.onSelectDestination}
        />
        <Landmarks
          destinations={props.destinations}
          layers={props.layers}
          selected={props.selected}
          onSelect={props.onSelectDestination}
        />
        <SelectedPin selected={props.selected} />
        {props.route && props.layers.routes && <RouteRibbon route={props.route} />}
        <PlayerMarker gps={props.gps} />
        <StreetLookHint mode={props.mode} />
        <StreetMovement active={props.mode === 'street'} obstacles={buildings} />
        <CameraRig
          mode={props.mode}
          selected={props.selected}
          route={props.route}
          cameraAction={props.cameraAction}
          walkTarget={props.walkTarget}
        />
      </Suspense>
    </Canvas>
  )
})
