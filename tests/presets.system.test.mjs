import test from 'node:test'
import assert from 'node:assert/strict'
import { system } from '../src/host/presets/system.ts'

test('system preset serves a live clock and host fields without network access', async () => {
  const env = { locale: 'en', version: '0.1.0', fetchPolicy: {} }
  const clock = {
    id: 'clock', label: 'time', preset: 'system', interface: 'clock', fields: { mode: 'time' },
    format: { kind: 'text', live: 'time' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const clocked = (await system.read([clock], env)).get('clock')
  assert.equal(clocked.status, 'ok')
  assert.equal(clocked.format.live, 'time')

  const host = {
    id: 'host', label: 'host', preset: 'system', interface: 'host', fields: { field: 'hostname' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const hosted = (await system.read([host], env)).get('host')
  assert.equal(hosted.status, 'ok')
  assert.equal(typeof hosted.text, 'string')
  assert.ok(hosted.text.length > 0)
})