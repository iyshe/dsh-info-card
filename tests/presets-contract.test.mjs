import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresets, functionCatalog, presetCatalog, signerCatalog, BUILTIN_PLATFORMS } from '../src/host/presets/index.ts'
import { seedPlatforms } from '../src/host/seeds.ts'
import { functionSpec } from '../src/host/core/functions.ts'

test('every platform becomes one runtime on the same contract', () => {
  const presets = createPresets(seedPlatforms())
  assert.deepEqual(presets.map(preset => preset.id), ['system', 'dsh', 'ark', 'wttr'])
  for (const preset of presets) {
    assert.equal(typeof preset.sourceKey, 'function')
    assert.equal(typeof preset.read, 'function')
    assert.equal(typeof preset.probe, 'function')
    assert.equal(typeof preset.statusHook, 'function')
    assert.ok(Array.isArray(preset.params))
  }
  assert.equal(presets.filter(preset => preset.builtin).length, 2)
})

test('fetch-group keys separate expressions and requests', () => {
  const presets = createPresets(seedPlatforms())
  const system = presets.find(preset => preset.id === 'system')
  const expressionDef = { platform: 'system', value: { kind: 'expression', expression: '$system.hostname' }, format: { kind: 'text' }, display: { type: 'text' } }
  assert.equal(system.sourceKey(expressionDef), 'expr:$system.hostname')
  const request = extra => ({ platform: 'system', value: { kind: 'request', method: 'GET', url: 'https://x.test/{param:region}' }, format: { kind: 'text' }, display: { type: 'text' }, ...extra })
  const a = system.sourceKey(request())
  const b = system.sourceKey(request({ sign: { scheme: 'hmac-auth' } }))
  assert.equal(a, b.replace('hmac-auth', ''))
  assert.ok(a.startsWith('req:GET|https://x.test/{param:region}|'))
})

test('the editor catalog omits secrets but keeps expression parameters', () => {
  const catalog = presetCatalog(createPresets(seedPlatforms()), 'zh-CN')
  const ark = catalog.find(entry => entry.id === 'ark')
  assert.equal(ark.label, '火山方舟')
  const secret = ark.params.find(param => param.type === 'secret')
  assert.equal(secret.value, undefined)
  assert.equal(secret.ref, 'IC_ARK')
  const system = catalog.find(entry => entry.id === 'system')
  assert.equal(system.builtin, true)
  assert.equal(system.params.find(param => param.key === 'ip').expression, '$getIp()')
})

test('function catalog exposes typed inputs and outputs', () => {
  const functions = functionCatalog('zh')
  const sum = functions.find(entry => entry.id === 'sum')
  assert.deepEqual(sum.inputs.map(input => [input.name, input.type]), [['a', 'number'], ['b', 'number'], ['rest', 'number']])
  assert.equal(sum.inputs[2].rest, true)
  assert.equal(sum.output, 'number')
  const random = functions.find(entry => entry.id === 'randomInt')
  assert.equal(random.volatile, true)
  // The retired weather function stays registered for stored expressions but is
  // filtered out of the editor catalog.
  assert.equal(functions.some(entry => entry.id === 'weather'), false)
  assert.equal(functionSpec('weather').deprecated, true)
  const ark = functions.find(entry => entry.id === 'arkUsage')
  assert.equal(ark.output.type, 'record')
  assert.deepEqual(ark.output.fields.map(field => field.name), ['value', 'limit', 'resetsAt'])
  assert.equal(functions.find(entry => entry.id === 'md5').kind, 'pure')
})

test('the Ark function cache key distinguishes its window and measure', () => {
  const spec = functionSpec('arkUsage')
  assert.notEqual(
    spec.cacheKey({ window: 'session', measure: 'used' }),
    spec.cacheKey({ window: 'weekly', measure: 'used' }),
  )
  assert.notEqual(
    spec.cacheKey({ window: 'session', measure: 'used' }),
    spec.cacheKey({ window: 'session', measure: 'remaining' }),
  )
})

test('signer catalog lists the available schemes', () => {
  const signers = signerCatalog('en')
  assert.deepEqual(signers.map(entry => entry.id), ['volc-v4', 'aws-v4', 'hmac-auth', 'basic'])
})

test('built-in platforms use expression parameters', () => {
  for (const platform of BUILTIN_PLATFORMS) {
    assert.equal(platform.baseUrl, undefined)
    for (const param of platform.params ?? []) {
      assert.equal(param.type, 'expression')
      assert.equal(typeof param.expression, 'string')
      assert.equal(param.fn, undefined)
    }
  }
})
