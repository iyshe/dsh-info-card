import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresets } from '../src/host/presets/index.ts'

test('every preset satisfies the adapter contract', () => {
  const presets = createPresets()
  assert.deepEqual(presets.map(preset => preset.id), ['deepseek', 'volcengine', 'qianfan', 'system', 'custom'])

  const ids = new Set()
  for (const preset of presets) {
    assert.equal(typeof preset.id, 'string')
    assert.ok(!ids.has(preset.id))
    ids.add(preset.id)
    assert.equal(typeof preset.label.en, 'string')
    assert.equal(typeof preset.label.zh, 'string')
    assert.ok(['ready', 'unverified'].includes(preset.status))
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
      request: { url: 'https://example.test/' },
      link: { url: 'https://example.test/usage' },
    }
    assert.equal(typeof preset.sourceKey(def), 'string')
    assert.ok(preset.sourceKey(def).length > 0)
    assert.equal(typeof preset.read, 'function')
    if (preset.probe !== undefined) assert.equal(typeof preset.probe, 'function')
  }
  assert.equal(presets.filter(preset => preset.probe !== undefined).map(preset => preset.id).join(','), 'custom')
})