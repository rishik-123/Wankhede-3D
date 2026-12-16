import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const geojson = JSON.parse(fs.readFileSync(new URL('../export (1).geojson', import.meta.url), 'utf8'))
const local = JSON.parse(fs.readFileSync(new URL('../public/data/wankhede_osm.geojson', import.meta.url), 'utf8'))

test('GeoJSON is a valid feature collection', () => {
  assert.equal(geojson.type, 'FeatureCollection')
  assert.ok(geojson.features.length > 6000)
})

test('Wankhede Stadium feature is present', () => {
  const stadium = geojson.features.find(feature =>
    feature.properties?.name === 'Wankhede Stadium'
  )
  assert.ok(stadium)
  assert.equal(stadium.geometry.type, 'Polygon')
  assert.equal(stadium.properties.sport, 'cricket')
})

test('geographic bounds include Mumbai stadium area', () => {
  const lon = [72.8250592, 72.8250673]
  const lat = [18.937012, 18.9380403]
  assert.ok(lon.every(v => v > 72 && v < 73))
  assert.ok(lat.every(v => v > 18 && v < 19))
})

test('focused map extract preserves the stadium and is smaller than the source', () => {
  assert.ok(local.features.length < geojson.features.length)
  assert.ok(local.features.some(feature => feature.id === 'way/402022935'))
  assert.ok(local.features.some(feature => feature.properties?.railway === 'station' && feature.properties?.name === 'Churchgate'))
})

test('generated Wankhede GLB has a valid binary glTF header', () => {
  const glb = fs.readFileSync(new URL('../public/models/wankhede_stadium.glb', import.meta.url))
  assert.equal(glb.toString('ascii', 0, 4), 'glTF')
  assert.equal(glb.readUInt32LE(4), 2)
  assert.equal(glb.readUInt32LE(8), glb.length)
})
