import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLocalRoute } from '../src/routing.ts'

test('local routing follows connected mapped segments', () => {
  const route = buildLocalRoute([0, 2], [9, 2], [[[0, 0], [5, 0], [10, 0]]])
  assert.ok(route)
  assert.ok(route.length >= 3)
  assert.deepEqual(route[0], [0, 2])
  assert.deepEqual(route.at(-1), [9, 2])
})

test('local routing does not fabricate a path across disconnected roads', () => {
  const route = buildLocalRoute(
    [0, 0],
    [100, 90],
    [[[0, 0], [5, 0]], [[90, 90], [100, 90]]],
  )
  assert.equal(route, null)
})

test('local routing rejects points too far from the mapped network', () => {
  const route = buildLocalRoute([0, 100], [5, 0], [[[0, 0], [5, 0]]])
  assert.equal(route, null)
})
