import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresets, platformTypeCatalog } from '../src/host/presets/index.ts'

test('every preset satisfies the adapter contract', () => {
  const presets = createPresets()
  assert.deepEqual(presets.map(preset => preset.id), ['system', 'dsh', 'wttr'])
  const byId = new Map(presets.map(preset => [preset.id, preset]))
  assert.equal(byId.get('system').interfaces.length, 4)
  assert.equal(byId.get('system').interfaces.some(entry => entry.id === 'location'), true)
  assert.equal(byId.get('dsh').interfaces.length, 3)
  assert.equal(byId.get('dsh').interfaces.some(entry => entry.id === 'balance'), true)
  assert.equal(byId.get('dsh').interfaces.some(entry => entry.id === 'info'), true)
  assert.equal(byId.get('dsh').interfaces.some(entry => entry.id === 'usage'), true)
  const usage = byId.get('dsh').interfaces.find(entry => entry.id === 'usage')
  assert.deepEqual(usage.defaults.formatByField.metric.tokens, { kind: 'tokens' })
  assert.deepEqual(usage.defaults.formatByField.metric.cost, { kind: 'currency' })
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

test('a stored adapter platform resolves to its platform type and readouts', async () => {
  const platform = {
    id: 'ark',
    label: 'Ark',
    kind: 'adapter',
    adapter: 'volcengine-ark',
    baseUrl: 'https://open.volcengineapi.com',
    auth: { type: 'secret', secretRef: 'IC_ark' },
    params: [
      { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
      { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: 'AKLTexample' },
    ],
  }
  const presets = createPresets([platform])
  assert.deepEqual(presets.map(preset => preset.id), ['system', 'dsh', 'wttr', 'ark'])
  const ark = presets.find(preset => preset.id === 'ark')
  assert.equal(ark.kind, 'adapter')
  assert.equal(ark.adapter, 'volcengine-ark')
  assert.equal(ark.builtin, false)
  assert.equal(ark.interfaces.length, 1)
  assert.equal(ark.interfaces[0].id, 'coding-plan')
  assert.equal(typeof ark.sourceKey({ interface: 'coding-plan', fields: { window: 'session' } }), 'string')
  assert.equal(typeof ark.probe, 'function')
  assert.equal(ark.platform, platform)

  const types = platformTypeCatalog()
  assert.equal(types.length, 1)
  assert.equal(types[0].id, 'volcengine-ark')
  assert.equal(types[0].connection.baseUrl, 'https://open.volcengineapi.com')
  assert.equal(types[0].connection.auth.type, 'secret')
  assert.equal(JSON.stringify(types[0]).includes('SECRET'), false, 'the projection never carries a secret')
})

test('an unknown adapter stays visible but every item reports why it cannot read', async () => {
  const presets = createPresets([{
    id: 'mystery', label: 'Mystery', kind: 'adapter', adapter: 'gone',
    baseUrl: 'https://example.test', auth: { type: 'secret', secretRef: 'IC_mystery' }, params: [],
  }])
  const mystery = presets.find(preset => preset.id === 'mystery')
  assert.equal(mystery.kind, 'adapter')
  assert.equal(mystery.interfaces.length, 0)
  const metrics = await mystery.read([{ id: 'm', label: 'm', preset: 'mystery' }])
  assert.equal(metrics.get('m').status, 'error')
  assert.equal(metrics.get('m').error.code, 'unknown-adapter')
})
