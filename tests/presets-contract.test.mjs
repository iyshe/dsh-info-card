import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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

test('fetch-group keys derive from the script source', () => {
  const presets = createPresets(seedPlatforms())
  const system = presets.find(preset => preset.id === 'system')
  const script = 'async function (ctx) { return await ctx.system.hostname }'
  const expected = `script:${createHash('sha256').update(script).digest('hex')}`
  assert.equal(system.sourceKey({ platform: 'system', script, display: { type: 'text' } }), expected)
  assert.notEqual(system.sourceKey({ script }), system.sourceKey({ script: 'async function (ctx) { return 1 }' }))
})

test('the editor catalog omits secrets but keeps script parameters', () => {
  const catalog = presetCatalog(createPresets(seedPlatforms()), 'zh-CN')
  const ark = catalog.find(entry => entry.id === 'ark')
  assert.equal(ark.label, '火山方舟')
  const secret = ark.params.find(param => param.type === 'secret')
  assert.equal(secret.value, undefined)
  assert.equal(secret.ref, 'IC_ARK')
  const system = catalog.find(entry => entry.id === 'system')
  assert.equal(system.builtin, true)
  const ip = system.params.find(param => param.key === 'ip')
  assert.equal(ip.type, 'script')
  assert.match(ip.script, /ctx\.util\.getIp/)
})

test('a stored preset platform keeps its source and stays editable', () => {
  const platform = {
    id: 'wttr',
    label: '天气（wttr.in）',
    preset: 'wttr',
    params: [{ key: 'city', label: '城市', type: 'text', value: '' }],
  }
  const presets = createPresets([platform])
  const wttr = presets.find(preset => preset.id === 'wttr')
  assert.equal(wttr.builtin, false)
  assert.equal(wttr.preset, 'wttr')
  assert.equal(typeof wttr.read, 'function')
  assert.equal(typeof wttr.probe, 'function')
  assert.equal(wttr.params[0].key, 'city')
  const catalog = presetCatalog(presets, 'zh-CN')
  const entry = catalog.find(item => item.id === 'wttr')
  assert.equal(entry.builtin, false)
  assert.equal(entry.preset, 'wttr')
  assert.equal(entry.params[0].editable, true)
  assert.equal(catalog.find(item => item.id === 'system').preset, undefined)
})

test('function catalog exposes typed inputs and outputs', () => {
  const functions = functionCatalog('zh')
  const sum = functions.find(entry => entry.id === 'sum')
  assert.deepEqual(sum.inputs.map(input => [input.name, input.type]), [['a', 'number'], ['b', 'number'], ['rest', 'number']])
  assert.equal(sum.inputs[2].rest, true)
  assert.equal(sum.output, 'number')
  const random = functions.find(entry => entry.id === 'randomInt')
  assert.equal(random.volatile, true)
  // The retired weather function remains only as legacy expression metadata
  // for migration; it has no runtime implementation and is filtered out of the
  // editor catalog.
  assert.equal(functions.some(entry => entry.id === 'weather'), false)
  assert.equal(functionSpec('weather').deprecated, true)
  const ark = functions.find(entry => entry.id === 'arkUsage')
  assert.equal(ark.path, 'ctx.integration.ark.codingPlanUsage')
  assert.equal(ark.output.type, 'record')
  assert.deepEqual(ark.output.fields.map(field => field.name), ['value', 'limit', 'resetsAt'])
  assert.equal(functions.find(entry => entry.id === 'md5').kind, 'pure')
  const github = [
    ['githubStars', 'ctx.integration.github.stars'],
    ['githubWatchers', 'ctx.integration.github.watchers'],
    ['githubForks', 'ctx.integration.github.forks'],
  ]
  for (const [id, path] of github) {
    const entry = functions.find(item => item.id === id)
    assert.equal(entry.path, path)
    assert.deepEqual(entry.inputs.map(input => [input.name, input.type, input.required]), [['repo', 'text', true]])
    assert.equal(entry.output, 'number')
  }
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

test('built-in platforms use script parameters', () => {
  for (const platform of BUILTIN_PLATFORMS) {
    assert.equal(platform.baseUrl, undefined)
    for (const param of platform.params ?? []) {
      assert.equal(param.type, 'script')
      assert.equal(typeof param.script, 'string')
      assert.equal(param.fn, undefined)
    }
  }
})
