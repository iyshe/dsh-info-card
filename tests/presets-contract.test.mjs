import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresets } from '../src/host/presets/index.ts'

test('every preset satisfies the adapter contract', () => {
  const presets = createPresets()
  assert.deepEqual(presets.map(preset => preset.id), ['system', 'dsh', 'wttr'])
  const byId = new Map(presets.map(preset => [preset.id, preset]))
  assert.equal(byId.get('system').interfaces.length, 4)
  assert.equal(byId.get('system').interfaces.some(entry => entry.id === 'location'), true)
  assert.equal(byId.get('dsh').interfaces.length, 2)
  assert.equal(byId.get('dsh').interfaces.some(entry => entry.id === 'balance'), true)
  assert.equal(byId.get('dsh').interfaces.some(entry => entry.id === 'info'), true)
  assert.equal(byId.get('wttr').interfaces.length, 7)
  assert.equal(byId.get('wttr').interfaces.every(entry => entry.shaped === true), true)

  const ids = new Set()
  for (const preset of presets) {
    assert.equal(typeof preset.id, 'string')
    assert.ok(!ids.has(preset.id))
    ids.add(preset.id)
    assert.equal(typeof preset.label.en, 'string')
    assert.equal(typeof preset.label.zh, 'string')
    assert.ok(['ready', 'unverified'].includes(preset.status))
    assert.equal(preset.builtin, true)
    assert.ok(Array.isArray(preset.interfaces) && preset.interfaces.length > 0)

    const interfaceIds = new Set()
    for (const entry of preset.interfaces) {
      assert.equal(typeof entry.id, 'string')
      assert.ok(!interfaceIds.has(entry.id))
      interfaceIds.add(entry.id)
      assert.equal(typeof entry.label.en, 'string')
      assert.equal(typeof entry.label.zh, 'string')
      assert.equal(typeof entry.capability, 'string')
      assert.ok(Array.isArray(entry.fields))
    }

    const def = {
      id: 'contract',
      preset: preset.id,
      interface: preset.interfaces[0].id,
      fields: {},
      link: { url: 'https://example.test/usage' },
    }
    assert.equal(typeof preset.sourceKey(def), 'string')
    assert.ok(preset.sourceKey(def).length > 0)
    assert.equal(typeof preset.read, 'function')
    if (preset.probe !== undefined) assert.equal(typeof preset.probe, 'function')
  }
  assert.equal(presets.filter(preset => preset.probe !== undefined).length, 0, 'built-in adapters expose no declarative probe')
})
