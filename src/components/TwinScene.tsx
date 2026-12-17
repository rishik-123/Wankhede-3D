import { memo, Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, PointerLockControls, Sky, useGLTF, useProgress } from '@react-three/drei'
import * as THREE from 'three'
import {
  Buildings,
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
      <primitive object={clone} position={[5, 0, 39]} scale={[1.05, 1.25, 1.42]} />
      {/* Grand stadium plaza apron */}
      <mesh position={[5, 0.04, 39]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[86, 108, 48]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.85} />
      </mesh>
      {/* Stadium floodlight glow */}
      <pointLight position={[5, 68, 39]} intensity={1.8} distance={260} color="#fff7ed" />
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

function StadiumLabel({ visible, onClick }: { visible: boolean; onClick: () => void }) {
  if (!visible) return null
  return (
    <Html position={[5, 68, 39]} center distanceFactor={165} zIndexRange={[8, 0]}>
      <button type="button" className="map-label stadium-label" onClick={onClick}>
        WANKHEDE STADIUM
      </button>
    </Html>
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
      dpr={[1, 1.25]}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.94 }}
      camera={{ position: [390, 590, 540], fov: 44, near: 0.1, far: 5000 }}
      onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFSoftShadowMap }}
    >
      <color attach="background" args={['#9db8c6']} />
      <fog attach="fog" args={['#c4c9c4', 1100, 3400]} />
      <Sky sunPosition={[170, 105, 100]} turbidity={5} rayleigh={0.9} mieCoefficient={0.004} />
      <ambientLight intensity={0.48} />
      <hemisphereLight args={['#eef4ff', '#7d735e', 0.65]} />
      <directionalLight
        position={[230, 310, 170]}
        intensity={1.55}
        color="#fff2de"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-900}
        shadow-camera-right={900}
        shadow-camera-top={900}
        shadow-camera-bottom={-900}
        shadow-camera-near={50}
        shadow-camera-far={1600}
      />
      <directionalLight position={[-160, 120, -130]} intensity={0.4} color="#dcecff" />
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
          onClick={() => stadiumDest && props.onSelectDestination(stadiumDest)}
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
