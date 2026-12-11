import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresets } from '../src/host/presets/index.ts'

test('unverified platforms return links rather than fabricated numbers', async () => {
  const presets = createPresets()
  for (const id of ['volcengine', 'qianfan']) {
    const preset = presets.find(entry => entry.id === id)
    const linkDefs = [{ id: `${id}-link`, label: id, preset: id, interface: preset.interfaces[0].id, format: { kind: 'link' }, display: { type: 'link' } }]
    const metrics = await preset.read(linkDefs, { locale: 'en', version: '0.1.0', fetchPolicy: {} })
    const metric = metrics.get(`${id}-link`)
    assert.equal(metric.status, 'link')
    assert.equal(metric.value, undefined)
  }
})