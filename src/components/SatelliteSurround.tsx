import { memo, useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { project, STADIUM } from '../geo'

const ZOOM = 16
const MAX_CACHED_TILES = 36
const tileTextureCache = new Map<string, THREE.Texture>()
const sharedTileGeom = new THREE.PlaneGeometry(1, 1)

interface TileSpec {
  key: string
  cx: number
  cz: number
  w: number
  h: number
  url: string
}

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z)
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z)
}

function tileXToLon(tx: number, z: number): number {
  return (tx / 2 ** z) * 360 - 180
}

function tileYToLat(ty: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * ty) / 2 ** z
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
}

function buildTileGrid(radiusTiles: number): TileSpec[] {
  const cxTile = lonToTileX(STADIUM.lon, ZOOM)
  const cyTile = latToTileY(STADIUM.lat, ZOOM)
  const tiles: TileSpec[] = []

  for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      const tx = cxTile + dx
      const ty = cyTile + dy
      const [x0, z0] = project(tileXToLon(tx, ZOOM), tileYToLat(ty, ZOOM))
      const [x1, z1] = project(tileXToLon(tx + 1, ZOOM), tileYToLat(ty + 1, ZOOM))
      tiles.push({
        key: `${ZOOM}-${tx}-${ty}`,
        cx: (x0 + x1) / 2,
        cz: (z0 + z1) / 2,
        w: Math.abs(x1 - x0),
        h: Math.abs(z1 - z0),
        url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${ZOOM}/${ty}/${tx}`,
      })
    }
  }
  return tiles
}

function setCachedTexture(url: string, tex: THREE.Texture) {
  if (tileTextureCache.size >= MAX_CACHED_TILES && !tileTextureCache.has(url)) {
    const oldestKey = tileTextureCache.keys().next().value
    if (oldestKey) {
      tileTextureCache.get(oldestKey)?.dispose()
      tileTextureCache.delete(oldestKey)
    }
  }
  tileTextureCache.set(url, tex)
}

const SatelliteTile = memo(function SatelliteTile({ tile }: { tile: TileSpec }) {
  const [tex, setTex] = useState<THREE.Texture | null>(() => tileTextureCache.get(tile.url) ?? null)

  useEffect(() => {
    const existing = tileTextureCache.get(tile.url)
    if (existing) {
      setTex(existing)
      return
    }
    let active = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')

    const attemptLoad = (retriesLeft: number) => {
      if (!active) return
      loader.load(
        tile.url,
        t => {
          if (!active) {
            t.dispose()
            return
          }
          t.colorSpace = THREE.SRGBColorSpace
          t.wrapS = THREE.ClampToEdgeWrapping
          t.wrapT = THREE.ClampToEdgeWrapping
          t.minFilter = THREE.LinearMipmapLinearFilter
          t.magFilter = THREE.LinearFilter
          t.anisotropy = 4
          setCachedTexture(tile.url, t)
          setTex(t)
        },
        undefined,
        () => {
          if (!active || retriesLeft <= 0) return
          timer = setTimeout(() => attemptLoad(retriesLeft - 1), 1500)
        },
      )
    }

    attemptLoad(2)
    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
  }, [tile.url])

  if (!tex) return null

  return (
    <mesh
      position={[tile.cx, -0.06, tile.cz]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[tile.w, tile.h, 1]}
      geometry={sharedTileGeom}
      receiveShadow
      renderOrder={-2}
    >
      <meshStandardMaterial
        map={tex}
        roughness={0.95}
        metalness={0}
        polygonOffset
        polygonOffsetFactor={1}
        polygonOffsetUnits={1}
      />
    </mesh>
  )
})

export const SatelliteSurround = memo(function SatelliteSurround({ visible }: { visible: boolean }) {
  const tiles = useMemo(() => buildTileGrid(2), [])
  if (!visible) return null
  return (
    <group name="satellite-surround">
      {tiles.map(tile => (
        <SatelliteTile key={tile.key} tile={tile} />
      ))}
    </group>
  )
})
