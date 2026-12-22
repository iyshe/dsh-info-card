import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPlatformRuntime } from '../src/host/presets/runtime.ts'
import { clearObservedDependencies, observedDependencyMap } from '../src/host/core/script-context.ts'

function envOf(options = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), 'info-card-node-read-'))
  return {
    dir,
    nodeModuleDir: join(dir, 'node'),
    processEnv: options.processEnv ?? {},
    resolveCredential: async ref => options.secrets?.[ref],
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    fetchImpl: async () => {
      throw new Error('unexpected network request')
    },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
  }
}

const platform = createPlatformRuntime({
  id: 'demo',
  label: 'Demo',
  builtin: false,
  params: [
    { key: 'region', label: 'Region', type: 'text', value: 'cn' },
    { key: 'derived', label: 'Derived', type: 'script', script: 'async function (ctx) { return await ctx.util.md5("abc") }' },
  ],
})

function withDemo(env) {
  env.runtimesById = new Map([['demo', platform]])
  return env
}

function def(id, script, extra = {}) {
  return { id, label: id, platform: 'demo', script, display: { type: 'text' }, ...extra }
}

test('Node value and color functions run through the normal read path', async () => {
  const env = withDemo(envOf())
  const file = join(env.dir, 'value.txt')
  writeFileSync(file, 'hot\n')
  const metric = await platform.read([def('node-read', `async function (ctx, node) {
    const fs = await node.import('node:fs/promises')
    return (await fs.readFile(${JSON.stringify(file)}, 'utf8')).trim()
  }`, {
    colorScript: `async function (value, ctx, node) {
      const os = await node.import('node:os')
      return value === 'hot' && os.platform() ? 'danger' : 'default'
    }`,
  })], env)
  const value = metric.get('node-read')
  assert.equal(value.status, 'ok')
  assert.equal(value.value, 'hot')
  assert.equal(value.color, 'danger')
})

test('Node color failures fall back without changing a successful value', async () => {
  const env = withDemo(envOf())
  const metrics = await platform.read([
    def('node-color-error', 'async function (ctx) { return "ok" }', {
      colorScript: 'async function (value, ctx, node) { throw new Error("color failed") }',
    }),
    def('node-color-invalid', 'async function (ctx) { return "ok" }', {
      colorScript: 'async function (value, ctx, node) { return { color: "danger" } }',
    }),
  ], env)
  for (const id of ['node-color-error', 'node-color-invalid']) {
    assert.equal(metrics.get(id).status, 'ok')
    assert.equal(metrics.get(id).value, 'ok')
    assert.equal(metrics.get(id).color, undefined)
  }
})

test('Node values still follow the display value validator', async () => {
  const env = withDemo(envOf())
  const metrics = await platform.read([def('node-object', 'async function (ctx, node) { return { value: "ok" } }')], env)
  assert.equal(metrics.get('node-object').status, 'error')
  assert.equal(metrics.get('node-object').error.code, 'invalid-result')
})

test('Node parameter reads keep dependency observation', async () => {
  clearObservedDependencies()
  const env = withDemo(envOf())
  const metrics = await platform.read([
    def('node-dependency', 'async function (ctx, node) { return String(await ctx.params.region) }'),
  ], env)
  assert.equal(metrics.get('node-dependency').value, 'cn')
  assert.ok(observedDependencyMap().get('def:node-dependency')?.get('demo')?.has('region'))
})

test('probeDef and same-source evaluation use the Node path', async () => {
  const env = withDemo(envOf())
  const script = 'async function (ctx, node) { return String(Math.random()) }'
  const metrics = await platform.read([def('node-shared-a', script), def('node-shared-b', script)], env)
  assert.equal(metrics.get('node-shared-a').status, 'ok')
  assert.equal(metrics.get('node-shared-a').value, metrics.get('node-shared-b').value)
  const probe = await platform.probe(def('node-probe', 'async function (ctx, node) { return "probed" }'), env)
  assert.equal(probe.status, 'ok')
  assert.equal(probe.metric.value, 'probed')
})

test('adding or removing the node parameter switches runtime without persisted state', async () => {
  const env = withDemo(envOf())
  const quick = { ...def('switchable', 'async function (ctx) { return typeof process }') }
  const first = await platform.read([quick], env)
  assert.equal(first.get('switchable').value, 'undefined')
  const node = def('switchable', 'async function (ctx, node) { return typeof process }')
  const second = await platform.read([node], env)
  assert.equal(second.get('switchable').value, 'object')
  assert.equal(Object.prototype.hasOwnProperty.call(node, 'scriptRuntime'), false)
  assert.notEqual(platform.sourceKey(quick), platform.sourceKey(node))
})
