import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createScriptHost } from '../src/host/core/script-context.ts'
import { createParamResolver } from '../src/host/core/resolver.ts'
import { runDefScript } from '../src/host/core/script-context.ts'
import { runNodeScript } from '../src/host/core/node-script-runtime.ts'
import { validateScripts } from '../src/host/core/validate.ts'

function fixture(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-node-'))
  const platform = {
    id: 'demo',
    label: 'Demo',
    builtin: false,
    params: [
      { key: 'region', label: 'Region', type: 'text', value: 'cn' },
      { key: 'token', label: 'Token', type: 'secret', ref: 'IC_DEMO' },
      { key: 'derived', label: 'Derived', type: 'script', script: 'async function (ctx) { return await ctx.util.md5("abc") }' },
    ],
  }
  const env = {
    processEnv: options.processEnv ?? {},
    resolveCredential: async ref => options.secrets?.[ref],
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: options.fetchImpl,
    nodeModuleDir: join(dir, 'node'),
    runtimesById: new Map([['demo', platform]]),
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
    systemUsage: {
      cpu: async () => 0.25,
      memory: () => 0.5,
    },
    dsh: { version: '1.2.3' },
  }
  const resolver = createParamResolver(env.runtimesById, env)
  const host = createScriptHost({ env, platform, resolver, owner: 'test' })
  return { dir, platform, env, resolver, host }
}

test('Node value scripts receive ctx and node and run in a real Node process', async () => {
  const { platform, env, resolver } = fixture()
  const result = await runDefScript({
    def: {
      id: 'node-version',
      script: 'async function (ctx, node) { return process.version + " " + typeof node.require + " " + typeof node.import }',
    },
    kind: 'value',
    env,
    platform,
    resolver,
  })
  assert.match(result, /^v\d+\.\d+\.\d+ function function$/)
})

test('node.require, node.import and dynamic import use the dedicated script directory', async () => {
  const { platform, env, resolver } = fixture()
  const moduleDir = env.nodeModuleDir
  mkdirSync(join(moduleDir, 'node_modules', 'fixture-package'), { recursive: true })
  writeFileSync(join(moduleDir, 'node_modules', 'fixture-package', 'package.json'), JSON.stringify({
    name: 'fixture-package',
    type: 'module',
    exports: { import: './import.mjs', require: './require.cjs' },
  }))
  writeFileSync(join(moduleDir, 'node_modules', 'fixture-package', 'import.mjs'), 'export const flavor = "import"\n')
  writeFileSync(join(moduleDir, 'node_modules', 'fixture-package', 'require.cjs'), 'exports.flavor = "require"\n')
  writeFileSync(join(moduleDir, 'local-helper.mjs'), 'export const helper = "local"\n')
  const result = await runDefScript({
    def: {
      id: 'node-modules',
      script: `async function (ctx, node) {
        const imported = await node.import('fixture-package')
        const required = node.require('fixture-package')
        const directRequired = require('fixture-package')
        const local = await import('./local-helper.mjs')
        const os = node.require('node:os')
        return [
          imported.flavor,
          required.flavor,
          directRequired.flavor,
          local.helper,
          typeof os.platform,
          typeof fetch,
          node.process === process,
          node.Buffer === Buffer,
        ]
      }`,
    },
    kind: 'value',
    env,
    platform,
    resolver,
  })
  assert.deepEqual(result, ['import', 'require', 'require', 'local', 'function', 'function', true, true])
})

test('Node functions keep synchronous and awaitable ctx capabilities', async () => {
  const { platform, env, resolver } = fixture({
    processEnv: { SET: 'yes' },
    secrets: { IC_DEMO: 's3cret' },
    fetchImpl: async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  const result = await runDefScript({
    def: {
      id: 'node-ctx',
      script: `async function (ctx, node) {
        return [
          await ctx.params.region,
          await ctx.platforms.demo.params.region,
          await ctx.params.derived,
          ctx.env.SET,
          await ctx.system.version,
          ctx.util.format.currency(12.5, '¥'),
          ctx.util.format.percent(0.5, 1),
          ctx.util.regex.numbers('a1b2'),
          await ctx.util.md5('abc'),
          (await ctx.request({ url: 'https://api.test/v1' })).ok,
        ]
      }`,
    },
    kind: 'value',
    env,
    platform,
    resolver,
  })
  assert.deepEqual(result, [
    'cn',
    'cn',
    '900150983cd24fb0d6963f7d28e17f72',
    'yes',
    '1.2.3',
    '¥12.50',
    '0.5%',
    [1, 2],
    '900150983cd24fb0d6963f7d28e17f72',
    true,
  ])
})

test('a forbidden ctx.request still fails inside a Node function', async () => {
  const { platform, env, resolver } = fixture()
  await assert.rejects(
    runDefScript({
      def: {
        id: 'node-request',
        script: `async function (ctx, node) { return await ctx.request({ url: 'http://localhost/private' }) }`,
      },
      kind: 'value',
      env,
      platform,
      resolver,
    }),
    error => error.code === 'invalid-url' || error.code === 'private-address',
  )
})

test('Node errors, missing configuration and validation keep host codes', async () => {
  const { platform, env, resolver, host } = fixture()
  await assert.rejects(
    runDefScript({
      def: { id: 'node-error', script: 'async function (ctx, node) { throw Object.assign(new Error("nope"), { code: "custom-code" }) }' },
      kind: 'value', env, platform, resolver,
    }),
    error => error.code === 'custom-code' && /nope/.test(error.message),
  )
  await assert.rejects(
    runDefScript({
      def: { id: 'node-missing', script: 'async function (ctx, node) { return await ctx.params.token }' },
      kind: 'value', env, platform, resolver,
    }),
    error => error.code === 'missing-credential' && error.unconfigured === true,
  )
  assert.deepEqual(await validateScripts({ script: 'async function (ctx, node) { return process.version }' }), { ok: true })
  const bad = await validateScripts({ script: 'async function (ctx, node) { return ( }' })
  assert.equal(bad.ok, false)
  assert.equal(bad.error.field, 'script')
  host.nodeModuleDir = env.nodeModuleDir
})

test('Node timeout, cancellation and non-zero exit are contained', async () => {
  const { platform, env, resolver, host } = fixture()
  await assert.rejects(
    runNodeScript({
      source: 'async function (ctx, node) { while (true) {} }',
      kind: 'value',
      host,
      limits: { wallLimitMs: 80 },
    }),
    error => error.code === 'script-timeout',
  )
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(
    runNodeScript({
      source: 'async function (ctx, node) { await new Promise(resolve => setTimeout(resolve, 5000)); return "done" }',
      kind: 'value',
      host,
      signal: controller.signal,
    }),
    error => error.code === 'aborted',
  )
  await assert.rejects(
    runDefScript({
      def: { id: 'node-exit', script: 'async function (ctx, node) { process.exit(7) }' },
      kind: 'value', env, platform, resolver,
    }),
    error => error.code === 'script-error',
  )
  const after = await runDefScript({
    def: { id: 'node-after', script: 'async function (ctx, node) { return "alive" }' },
    kind: 'value', env, platform, resolver,
  })
  assert.equal(after, 'alive')
})

test('Node result size and concurrency are bounded', async () => {
  const { platform, env, resolver, host } = fixture()
  await assert.rejects(
    runDefScript({
      def: { id: 'node-large', script: 'async function (ctx, node) { return "x".repeat(70 * 1024) }' },
      kind: 'value', env, platform, resolver,
    }),
    error => error.code === 'script-result-too-large',
  )
  let active = 0
  let peak = 0
  const original = host.callFunction
  host.callFunction = async (name, args) => {
    active += 1
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 150))
    active -= 1
    return original(name, args)
  }
  await Promise.all(Array.from({ length: 3 }, () => runNodeScript({
    source: 'async function (ctx, node) { return await ctx.util.md5("abc") }',
    kind: 'value',
    host,
  })))
  assert.ok(peak >= 1 && peak <= 2, `peak Node host-call concurrency ${peak} should stay within bounds`)
})

test('mixed Node and QuickJS concurrency resolves shared parameters without deadlock', async () => {
  const { platform, env, resolver } = fixture()
  const tasks = []
  for (let index = 0; index < 6; index += 1) {
    tasks.push(runDefScript({
      def: {
        id: `mixed-node-${index}`,
        script: 'async function (ctx, node) { return "n:" + await ctx.params.derived }',
      },
      kind: 'value', env, platform, resolver,
    }))
  }
  for (let index = 0; index < 4; index += 1) {
    tasks.push(runDefScript({
      def: {
        id: `mixed-quick-${index}`,
        script: 'async function (ctx) { return "q:" + await ctx.params.derived }',
      },
      kind: 'value', env, platform, resolver,
    }))
  }
  const results = await Promise.all(tasks)
  assert.deepEqual(results.slice(0, 6), Array(6).fill('n:900150983cd24fb0d6963f7d28e17f72'))
  assert.deepEqual(results.slice(6), Array(4).fill('q:900150983cd24fb0d6963f7d28e17f72'))
})

test('timeouts and aborts under load release Node slots for queued work', async () => {
  const { host } = fixture()
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 25)
  const results = await Promise.allSettled([
    runNodeScript({
      source: 'async function (ctx, node) { while (true) {} }',
      kind: 'value', host, limits: { wallLimitMs: 80 },
    }),
    runNodeScript({
      source: 'async function (ctx, node) { await new Promise(resolve => setTimeout(resolve, 5000)); return "late" }',
      kind: 'value', host, signal: controller.signal,
    }),
    runNodeScript({
      source: 'async function (ctx, node) { return "queued-ok" }',
      kind: 'value', host,
    }),
  ])
  assert.equal(results[0].status, 'rejected')
  assert.equal(results[0].reason.code, 'script-timeout')
  assert.equal(results[1].status, 'rejected')
  assert.equal(results[1].reason.code, 'aborted')
  assert.equal(results[2].status, 'fulfilled')
  assert.equal(results[2].value, 'queued-ok')
})

test('completed Node evaluations do not leave child-process handles behind', async () => {
  const { host } = fixture()
  await Promise.all(Array.from({ length: 3 }, (_, index) => runNodeScript({
    source: `async function (ctx, node) { return ${index} }`,
    kind: 'value',
    host,
  })))
  await new Promise(resolve => setTimeout(resolve, 200))
  const children = process._getActiveHandles().filter(handle => handle?.constructor?.name === 'ChildProcess')
  assert.deepEqual(children.map(handle => handle.spawnfile), [])
})
