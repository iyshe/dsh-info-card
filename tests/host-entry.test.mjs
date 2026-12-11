import test from 'node:test'
import assert from 'node:assert/strict'

const host = await import('../lib/index.js')

test('the built Host entry exports its inject list and apply', () => {
  assert.deepEqual(host.inject, ['webServer', 'connection'])
  assert.equal(typeof host.apply, 'function')
})