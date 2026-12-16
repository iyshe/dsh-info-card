import test from 'node:test'
import assert from 'node:assert/strict'
import { collectScriptDependencies, scanScriptRefs } from '../src/host/core/script-deps.ts'
import { createScriptHost, observedDependencyMap } from '../src/host/core/script-context.ts'
import { createParamResolver } from '../src/host/core/resolver.ts'
import { runScript } from '../src/host/core/script-runtime.ts'

test('static scanning finds literal current and cross-platform references', () => {
  const refs = scanScriptRefs(`async function (ctx) {
    const a = await ctx.params.region
    const b = await ctx.platforms["other-demo"].params.limit
    const c = await ctx.platforms.demo.params.region
    const dynamic = "region"
    const d = await ctx.params[dynamic]
    return [a, b, c, d]
  }`)
  assert.deepEqual(refs.own, ['region'])
  assert.deepEqual([...refs.platforms.entries()].map(([platform, keys]) => [platform, keys.sort()]).sort((a, b) => a[0].localeCompare(b[0])), [
    ['demo', ['region']],
    ['other-demo', ['limit']],
  ])
})

test('dependency counts combine definitions and parameter scripts', () => {
  const platforms = [
    { id: 'a', params: [{ key: 'one', type: 'text', value: '1' }] },
    { id: 'b', params: [{ key: 'mirror', type: 'script', script: 'async function (ctx) { return await ctx.platforms.a.params.two }' }] },
  ]
  const defs = [
    { id: 'x', platform: 'a', script: 'async function (ctx) { return await ctx.params.one }' },
    { id: 'y', platform: 'b', script: 'async function (ctx) { return await ctx.platforms.a.params.one }' },
  ]
  const counts = collectScriptDependencies({ defs, platforms }, new Map())
  assert.deepEqual([...counts.paramRefs.get('a:one').defs].sort(), ['x', 'y'])
  assert.deepEqual([...counts.platformRefs.get('a').defs].sort(), ['x', 'y'])
  assert.deepEqual([...counts.platformRefs.get('a').params], ['b:mirror'])
  assert.deepEqual([...counts.paramRefs.get('a:two').params], ['b:mirror'])
})

test('runtime observations record dynamic parameter reads for deletion counts', async () => {
  const runtimes = new Map([['a', {
    id: 'a', label: 'A', builtin: false,
    params: [{ key: 'two', label: 'Two', type: 'text', value: '2' }],
  }]])
  const env = {
    processEnv: {},
    resolveCredential: async () => undefined,
    fetchPolicy: { timeoutMs: 1000 },
    runtimesById: runtimes,
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
  }
  const resolver = createParamResolver(runtimes, env)
  const host = createScriptHost({ env, platform: runtimes.get('a'), resolver, owner: 'def:dynamic-dependency' })
  const script = 'async function (ctx) { const key = "two"; return String(await ctx.params[key]) }'
  assert.deepEqual(await runScript({ source: script, kind: 'value', host }), '2')
  assert.deepEqual([...observedDependencyMap().get('def:dynamic-dependency').get('a')], ['two'])
  const counts = collectScriptDependencies({
    defs: [{ id: 'dynamic-dependency', platform: 'a', script }],
    platforms: [...runtimes.values()],
  })
  assert.deepEqual([...counts.paramRefs.get('a:two').defs], ['dynamic-dependency'])
})
