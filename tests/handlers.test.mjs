import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore, defaultZones } from '../src/host/stores/layout-store.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { createPresets } from '../src/host/presets/index.ts'
import { createHandlers } from '../src/host/channel/handlers.ts'
import { seedPlatforms } from '../src/host/seeds.ts'
import { getTemplate, templateCatalog } from '../src/host/templates/index.ts'

function harness(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-handlers-'))
  const store = new MetricsStore(dir)
  store.seedPlatforms(seedPlatforms())
  const layout = new LayoutStore(dir)
  const scheduler = new Scheduler()
  const presets = () => createPresets(store.platforms)
  const vault = new Map()
  const credentials = () => ({
    async describe(ref) {
      const value = vault.get(ref)
      return { configured: value !== undefined, writable: true, masked: value === undefined ? undefined : '****' }
    },
    async set(ref, value) { vault.set(ref, value) },
    async unset(ref) { vault.delete(ref) },
    async resolve(ref) {
      const value = vault.get(ref)
      return value === undefined ? undefined : { value, source: 'file' }
    },
  })
  const buildEnv = () => ({
    locale: 'en',
    version: '0.1.0',
    getAccount: () => undefined,
    getPlatformSession: () => undefined,
    resolveCredential: async ref => vault.get(ref),
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 0 }),
    fetchPolicy: { timeoutMs: 8000, maxResponseBytes: 262_144, allowHttp: false },
    fetchImpl: options.fetchImpl ?? (async () => new Response(JSON.stringify({ data: { balance: 12.5 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })),
    lookupImpl: async () => [{ address: '93.184.216.34' }],
  })
  const handler = createHandlers({
    store, layout, scheduler, presets, buildEnv, credentials,
    dataDir: { path: dir, source: 'plugin', reasons: [] },
  })
  return { handler, store, layout, scheduler, dir, vault }
}

const demoPlatform = {
  id: 'demo',
  label: 'Demo',
  params: [
    { key: 'region', label: 'Region', type: 'text', value: 'cn' },
    { key: 'apiKey', label: 'Key', type: 'secret', ref: 'IC_DEMO' },
  ],
}

function templatePlatformPayload(templateId, platformId, locale = 'en') {
  const template = templateCatalog(locale).find(entry => entry.id === templateId)
  return {
    id: platformId,
    label: template.platform.label,
    params: template.platform.params.map(param => ({ ...param })),
  }
}
const linkDef = {
  id: 'usage-link',
  label: '使用页',
  platform: 'demo',
  script: 'async function (ctx) { return "https://example.test/usage" }',
  display: { type: 'text' },
}

test('ping answers', async () => {
  const { handler } = harness()
  const result = await handler('ping', {}, undefined)
  assert.equal(result.ok, true)
})

test('definitions expose platforms, functions and signers', async () => {
  const { handler } = harness()
  const result = await handler('definitions', {}, undefined)
  assert.equal(result.ok, true)
  assert.ok(result.value.platforms.some(platform => platform.id === 'system' && platform.builtin === true))
  assert.ok(result.value.platforms.some(platform => platform.id === 'ark'))
  assert.ok(Array.isArray(result.value.functions) && result.value.functions.length > 0)
  assert.ok(Array.isArray(result.value.signers) && result.value.signers.length > 0)
  assert.ok(Array.isArray(result.value.scriptApi.members) && result.value.scriptApi.members.length > 0)
  assert.equal(typeof result.value.dependencies, 'object')
  assert.ok(Array.isArray(result.value.templates) && result.value.templates.length === 2)
  assert.equal(result.value.platformTypes, undefined)
  assert.equal(result.value.settings.timeoutMs, 8000)
  assert.equal(result.value.dataDir.source, 'plugin')
})

test('the definitions payload carries the template catalog in the active locale', async () => {
  const { handler } = harness()
  const en = await handler('definitions', { locale: 'en' }, undefined)
  const zh = await handler('definitions', { locale: 'zh-CN' }, undefined)
  assert.deepEqual(en.value.templates.map(template => template.id), ['wttr', 'ark'])
  assert.equal(en.value.templates.find(template => template.id === 'wttr').label, 'Weather')
  assert.equal(zh.value.templates.find(template => template.id === 'wttr').label, '天气')
  assert.equal(en.value.templates.find(template => template.id === 'wttr').defs.length, 7)
  assert.equal(en.value.templates.find(template => template.id === 'ark').defs.length, 3)
})

test('definitions and script analysis derive the Node runtime from the signature', async () => {
  const { handler } = harness()
  const result = await handler('definitions', { locale: 'en' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.scriptRuntimes['sys-ip'].script, 'quickjs')
  assert.match(result.value.nodeModuleDir, /node$/)
  const node = await handler('script/analyze', {
    source: 'async function (ctx, node) { return process.version }',
    kind: 'value',
  }, undefined)
  assert.deepEqual(node, { ok: true, value: { runtime: 'node' } })
  const quick = await handler('script/analyze', {
    source: 'async function (ctx) { return 1 }',
    kind: 'value',
  }, undefined)
  assert.deepEqual(quick, { ok: true, value: { runtime: 'quickjs' } })
  const color = await handler('script/analyze', {
    source: 'async function (value, ctx, node) { return "success" }',
    kind: 'color',
  }, undefined)
  assert.deepEqual(color, { ok: true, value: { runtime: 'node' } })
})

test('three Ark usage windows share one fetch and stay available', async () => {
  let calls = 0
  const { handler, vault } = harness({
    fetchImpl: async () => {
      calls += 1
      await new Promise(resolve => setTimeout(resolve, 20))
      return new Response(JSON.stringify({
        ResponseMetadata: { RequestId: 'r' },
        Result: { QuotaUsage: [
          { Level: 'session', Percent: 10 },
          { Level: 'weekly', Percent: 20 },
          { Level: 'monthly', Percent: 30 },
        ] },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })
  vault.set('IC_TEST', 'secret')
  const platform = await handler('platform/define', {
    platform: {
      id: 'arktest', label: 'Ark Test',
      params: [
        { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
        { key: 'accessKeyId', label: 'AK', type: 'text', value: 'AKLTexample' },
        { key: 'secretAccessKey', label: 'SK', type: 'secret', ref: 'IC_TEST' },
      ],
    },
  }, undefined)
  assert.equal(platform.ok, true)
  for (const window of ['session', 'weekly', 'monthly']) {
    const defined = await handler('define', {
      def: {
        id: `ark-${window}`, label: `Ark ${window}`, platform: 'arktest',
        script: `async function (ctx) { const usage = await ctx.integration.ark.codingPlanUsage("${window}", "used"); return usage.value / usage.limit }`,
        display: { type: 'bar' },
        refresh: { intervalSec: 300 },
      },
    }, undefined)
    assert.equal(defined.ok, true, window)
  }
  const result = await handler('refresh', {
    force: true,
    metrics: ['ark-session', 'ark-weekly', 'ark-monthly'],
  }, undefined)
  assert.equal(result.ok, true)
  const metrics = new Map(result.value.metrics.map(metric => [metric.id, metric]))
  assert.equal(calls, 1, 'the three windows share one GetCodingPlanUsage request')
  for (const [window, ratio] of [['session', 0.1], ['weekly', 0.2], ['monthly', 0.3]]) {
    const metric = metrics.get(`ark-${window}`)
    assert.equal(metric.status, 'ok', window)
    assert.equal(metric.value, ratio, window)
  }
})

test('a platform template creates the platform and its localized metadata in one save', async () => {
  const { handler, store } = harness()
  const created = await handler('platform/define', {
    platform: templatePlatformPayload('wttr', 'weather2', 'en'),
    templateId: 'wttr',
    locale: 'en',
  }, undefined)
  assert.equal(created.ok, true)
  assert.equal(created.value.platform.id, 'weather2')
  assert.equal('templateId' in created.value.platform, false)
  assert.equal(created.value.defs.length, 7)
  assert.ok(created.value.defs.every(def => def.platform === 'weather2'))
  assert.equal(created.value.defs[0].label, 'Current temperature')
  assert.equal(store.platforms.some(platform => platform.id === 'weather2'), true)
  assert.equal(store.defs.length, 7)

  const second = await handler('platform/define', {
    platform: templatePlatformPayload('wttr', 'weather3', 'zh-CN'),
    templateId: 'wttr',
    locale: 'zh-CN',
  }, undefined)
  assert.equal(second.ok, true)
  assert.equal(second.value.defs[0].label, '当前温度')
  assert.equal(second.value.defs[0].id, 'weather-current-temp-2')
  assert.equal(store.defs.length, 14)
})

test('template instances regenerate credential refs and unique metadata ids', async () => {
  const { handler, store } = harness()
  const first = await handler('platform/define', {
    platform: templatePlatformPayload('ark', 'ark2', 'en'),
    templateId: 'ark',
    locale: 'en',
  }, undefined)
  assert.equal(first.ok, true)
  const second = await handler('platform/define', {
    platform: templatePlatformPayload('ark', 'ark3', 'en'),
    templateId: 'ark',
    locale: 'en',
  }, undefined)
  assert.equal(second.ok, true)
  const refOf = id => store.platforms.find(platform => platform.id === id).params.find(param => param.key === 'secretAccessKey').ref
  assert.equal(refOf('ark2'), 'IC_ark2_SECRETACCESSKEY')
  assert.notEqual(refOf('ark2'), refOf('ark3'))
  assert.deepEqual(second.value.defs.map(def => def.id), ['ark-session-2', 'ark-weekly-2', 'ark-monthly-2'])
})

test('template validation failures leave no platform or metadata behind', async () => {
  const { handler, store } = harness()
  const platform = await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal(platform.ok, true)
  const platformsBefore = store.platforms.length
  const defsBefore = store.defs.length

  const wrongKey = templatePlatformPayload('wttr', 'weather-fail')
  wrongKey.params[0].key = 'town'
  const mismatch = await handler('platform/define', { platform: wrongKey, templateId: 'wttr' }, undefined)
  assert.equal(mismatch.ok, false)
  assert.equal(mismatch.error.code, 'template-mismatch')

  const duplicate = await handler('platform/define', {
    platform: templatePlatformPayload('wttr', 'demo'),
    templateId: 'wttr',
  }, undefined)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')

  const unknown = await handler('platform/define', {
    platform: templatePlatformPayload('wttr', 'weather-unknown'),
    templateId: 'missing-template',
  }, undefined)
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'unknown-template')
  assert.equal(store.platforms.length, platformsBefore)
  assert.equal(store.defs.length, defsBefore)
})

test('a metadata validation failure does not leave the template platform behind', async () => {
  const { handler, store } = harness()
  const template = getTemplate('wttr')
  const defs = template.defs
  template.defs = [{
    ...defs[0],
    script: 'async function (ctx) {',
  }]
  try {
    const result = await handler('platform/define', {
      platform: templatePlatformPayload('wttr', 'weather-broken'),
      templateId: 'wttr',
      locale: 'en',
    }, undefined)
    assert.equal(result.ok, false)
    assert.equal(store.platforms.some(platform => platform.id === 'weather-broken'), false)
    assert.equal(store.defs.length, 0)
  } finally {
    template.defs = defs
  }
})

test('platform CRUD reports affected metadata and never returns secrets', async () => {
  const { handler, store } = harness()
  const created = await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal(created.ok, true)
  assert.equal(created.value.platform.params.length, 2)

  await handler('define', { def: linkDef }, undefined)
  await handler('credential/set', { ref: 'IC_DEMO', value: 's3cret' }, undefined)
  const preview = await handler('platform/preview', { platform: demoPlatform }, undefined)
  assert.equal(preview.ok, true)
  assert.equal(preview.value.values.find(entry => entry.key === 'region').value, 'cn')
  assert.equal(preview.value.values.find(entry => entry.key === 'apiKey').value, undefined)
  assert.equal(preview.value.values.find(entry => entry.key === 'apiKey').configured, true)

  const updated = await handler('platform/update', {
    id: 'demo',
    platform: { ...demoPlatform, label: 'Demo 2' },
  }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.platform.label, 'Demo 2')

  const removed = await handler('platform/delete', { id: 'demo' }, undefined)
  assert.equal(removed.ok, true)
  assert.deepEqual(removed.value.affected, ['usage-link'])
  assert.equal(store.platforms.some(platform => platform.id === 'demo'), false)
})

test('platform creation ignores a submitted preset source, including the template path', async () => {
  const { handler, store } = harness()
  const forged = { ...demoPlatform, preset: 'wttr' }
  const created = await handler('platform/define', { platform: forged }, undefined)
  assert.equal(created.ok, true)
  assert.equal('preset' in created.value.platform, false)
  assert.equal('preset' in store.platforms.find(platform => platform.id === 'demo'), false)

  const templatePayload = { ...templatePlatformPayload('wttr', 'weather-forged', 'en'), preset: 'wttr' }
  const fromTemplate = await handler('platform/define', {
    platform: templatePayload,
    templateId: 'wttr',
    locale: 'en',
  }, undefined)
  assert.equal(fromTemplate.ok, true)
  assert.equal('preset' in fromTemplate.value.platform, false)
  assert.equal('preset' in store.platforms.find(platform => platform.id === 'weather-forged'), false)
})

test('platform update preserves the stored preset source and ignores submitted changes', async () => {
  const { handler, store } = harness()
  store.definePlatform({ id: 'preset-demo', label: 'Preset', params: [], preset: 'wttr' })
  const updated = await handler('platform/update', {
    id: 'preset-demo',
    platform: { id: 'preset-demo', label: 'Edited', params: [], preset: 'forged' },
  }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.platform.label, 'Edited')
  assert.equal(updated.value.platform.preset, 'wttr')
  const storedPreset = store.platforms.find(platform => platform.id === 'preset-demo')
  assert.equal(storedPreset.label, 'Edited')
  assert.equal(storedPreset.preset, 'wttr')

  const plain = await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal(plain.ok, true)
  const plainUpdate = await handler('platform/update', {
    id: 'demo',
    platform: { ...demoPlatform, label: 'Demo 2', preset: 'wttr' },
  }, undefined)
  assert.equal(plainUpdate.ok, true)
  assert.equal('preset' in plainUpdate.value.platform, false)
  assert.equal('preset' in store.platforms.find(platform => platform.id === 'demo'), false)
})

test('platform preview resolves script parameters without saving the platform', async () => {
  const { handler } = harness()
  const preview = await handler('platform/preview', {
    platform: {
      id: 'previewed', label: 'Previewed',
      params: [
        { key: 'region', label: 'Region', type: 'text', value: 'cn' },
        { key: 'digest', label: 'Digest', type: 'script', script: 'async function (ctx) { return await ctx.util.md5(await ctx.params.region) }' },
      ],
    },
  }, undefined)
  assert.equal(preview.ok, true)
  assert.equal(preview.value.values.find(entry => entry.key === 'region').value, 'cn')
  assert.equal(preview.value.values.find(entry => entry.key === 'digest').value, '7efdfc94655a25dcea3ec85e9bb703fa')
})

test('the script formatter endpoint rewrites a one-line function and reports syntax errors', async () => {
  const { handler } = harness()
  const formatted = await handler('script/format', {
    source: 'async function (ctx) { const value = await ctx.params.region; return String(value) }',
  }, undefined)
  assert.equal(formatted.ok, true)
  assert.match(formatted.value.source, /^async function \(ctx\) \{\n  const value = await ctx\.params\.region;\n  return String\(value\);\n\}$/)
  const invalid = await handler('script/format', { source: 'async function (ctx) {' }, undefined)
  assert.equal(invalid.ok, false)
  assert.equal(invalid.error.code, 'invalid-script')
})

test('define, update, delete and snapshot for a script metric', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  const created = await handler('define', { def: linkDef }, undefined)
  assert.equal(created.ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.ok, true)
  assert.equal(typeof snapshot.value.nextDueAt, 'number')
  const metric = snapshot.value.metrics.find(entry => entry.id === 'usage-link')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.value, 'https://example.test/usage')

  const updated = await handler('update', { id: 'usage-link', def: { ...linkDef, label: '使用页（改）' } }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.def.label, '使用页（改）')

  const removed = await handler('delete', { id: 'usage-link' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.removed, 'usage-link')
})

test('a request definition reads, tests and reports failures', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response(JSON.stringify({ data: { balance: 12.5 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  await handler('platform/define', { platform: demoPlatform }, undefined)
  const def = {
    id: 'balance',
    label: 'Balance',
    platform: 'demo',
    script: `async function (ctx) {
      const region = await ctx.params.region
      const data = await ctx.request({ method: "GET", url: "https://api.test/v1/balance?region=" + region })
      return ctx.util.format.currency(data.data.balance, "¥")
    }`,
    display: { type: 'text' },
    refresh: { intervalSec: 300 },
  }
  assert.equal((await handler('define', { def }, undefined)).ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'balance')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.value, '¥12.50')

  const tested = await handler('test', { def }, undefined)
  assert.equal(tested.ok, true)
  assert.equal(tested.value.status, 'ok')
  assert.equal(tested.value.values[0].value, '¥12.50')
  assert.equal(Object.prototype.hasOwnProperty.call(tested.value, 'raw'), false)
})

test('a failed request is reported on the metadata item', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } }),
  })
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('define', {
    def: {
      id: 'broken', label: 'Broken', platform: 'demo',
      script: 'async function (ctx) { const data = await ctx.request({ method: "GET", url: "https://api.test/v1" }); return String(data.x) }',
      display: { type: 'text' },
    },
  }, undefined)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'broken')
  assert.equal(metric.status, 'error')
})

test('an expression definition needs no request', async () => {
  const { handler } = harness()
  const paramDef = { id: 'region', label: 'Region', platform: 'demo', script: 'async function (ctx) { return String(await ctx.params.region) }', display: { type: 'text' } }
  const fnDef = { id: 'host', label: 'Host', platform: 'demo', script: 'async function (ctx) { return await ctx.util.hostInfo("hostname") }', display: { type: 'text' } }
  await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal((await handler('define', { def: paramDef }, undefined)).ok, true)
  assert.equal((await handler('define', { def: fnDef }, undefined)).ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.value.metrics.find(entry => entry.id === 'region').value, 'cn')
  assert.equal(typeof snapshot.value.metrics.find(entry => entry.id === 'host').value, 'string')
})

test('a duplicate id and an invalid script are refused', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('define', { def: linkDef }, undefined)
  const duplicate = await handler('define', { def: linkDef }, undefined)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')
  const bad = await handler('define', {
    def: { ...linkDef, id: 'bad-display', script: 'async function (ctx) {' },
  }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-script')
})

test('settings validate and update the request policy', async () => {
  const { handler } = harness()
  const bad = await handler('settings', { settings: { timeoutMs: 10 } }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-settings')
  const good = await handler('settings', { settings: { timeoutMs: 5000 } }, undefined)
  assert.equal(good.ok, true)
  assert.equal(good.value.settings.timeoutMs, 5000)
})

test('built-in metadata only allows editing the color function', async () => {
  const { handler, store } = harness({
    fetchImpl: async () => new Response(JSON.stringify({ ip: '203.0.113.5' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  const colorScript = 'async function (value, ctx) { return "success" }'
  const updated = await handler('update', {
    id: 'sys-ip',
    def: { id: 'sys-ip', colorScript },
  }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.def.colorScript, colorScript)
  assert.equal(store.builtinColors['sys-ip'], colorScript)

  const definitions = await handler('definitions', {}, undefined)
  assert.equal(definitions.value.defs.find(def => def.id === 'sys-ip').colorScript, colorScript)
  assert.equal(definitions.value.builtinColors['sys-ip'], colorScript)

  const refreshed = await handler('refresh', { force: true, metrics: ['sys-ip'] }, undefined)
  assert.equal(refreshed.value.metrics.find(metric => metric.id === 'sys-ip').color, 'success')

  const rejected = await handler('update', {
    id: 'sys-ip',
    def: { id: 'sys-ip', label: 'Changed', colorScript },
  }, undefined)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error.code, 'builtin-readonly')
  assert.equal(store.builtinColors['sys-ip'], colorScript)

  const badScript = await handler('update', {
    id: 'sys-ip',
    def: { id: 'sys-ip', colorScript: 'not a function' },
  }, undefined)
  assert.equal(badScript.ok, false)
  assert.equal(badScript.error.code, 'invalid-script')

  const cleared = await handler('update', {
    id: 'sys-ip',
    def: { id: 'sys-ip', colorScript: '' },
  }, undefined)
  assert.equal(cleared.ok, true)
  assert.equal(cleared.value.def.colorScript, undefined)
  assert.equal(store.builtinColors['sys-ip'], undefined)
})

test('built-in gauges allow editing the gauge size while keeping other fields read-only', async () => {
  const { handler, store } = harness()
  const colorScript = 'async function (value, ctx) { return "success" }'
  const colored = await handler('update', {
    id: 'sys-cpu-usage',
    def: { id: 'sys-cpu-usage', colorScript },
  }, undefined)
  assert.equal(colored.ok, true)

  const sized = await handler('update', {
    id: 'sys-cpu-usage',
    def: { id: 'sys-cpu-usage', display: { size: 'large' } },
  }, undefined)
  assert.equal(sized.ok, true)
  assert.equal(sized.value.def.display.type, 'gauge')
  assert.equal(sized.value.def.display.size, 'large')
  assert.equal(sized.value.def.colorScript, colorScript, 'a size-only update keeps the color override')
  assert.equal(store.builtinGaugeSizes['sys-cpu-usage'], 'large')
  assert.equal(store.builtinColors['sys-cpu-usage'], colorScript)

  const definitions = await handler('definitions', {}, undefined)
  assert.equal(definitions.value.defs.find(def => def.id === 'sys-cpu-usage').display.size, 'large')
  assert.equal(definitions.value.defs.find(def => def.id === 'sys-memory-usage').display.size, 'small')
  assert.equal(definitions.value.builtinGaugeSizes['sys-cpu-usage'], 'large')

  const refreshed = await handler('refresh', { force: true, metrics: ['sys-cpu-usage'] }, undefined)
  assert.equal(refreshed.ok, true)
  assert.equal(refreshed.value.metrics.find(metric => metric.id === 'sys-cpu-usage').display.size, 'large')

  const badSize = await handler('update', {
    id: 'sys-memory-usage',
    def: { id: 'sys-memory-usage', display: { size: 'huge' } },
  }, undefined)
  assert.equal(badSize.ok, false)
  assert.equal(badSize.error.code, 'invalid-display')

  const changedType = await handler('update', {
    id: 'sys-cpu-usage',
    def: { id: 'sys-cpu-usage', display: { type: 'text' } },
  }, undefined)
  assert.equal(changedType.ok, false)
  assert.equal(changedType.error.code, 'builtin-readonly')

  const wrongBuiltin = await handler('update', {
    id: 'sys-ip',
    def: { id: 'sys-ip', display: { size: 'large' } },
  }, undefined)
  assert.equal(wrongBuiltin.ok, false)
  assert.equal(wrongBuiltin.error.code, 'builtin-readonly')

  const tested = await handler('test', {
    def: { id: 'sys-memory-usage', display: { size: 'mini' } },
  }, undefined)
  assert.equal(tested.ok, true)
  assert.equal(tested.value.values[0].display, 'gauge')
  assert.equal(tested.value.values[0].size, 'mini')
})

test('built-in metadata testing accepts only a color draft', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response(JSON.stringify({ ip: '203.0.113.5' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  const tested = await handler('test', {
    def: { id: 'sys-ip', colorScript: 'async function (value, ctx) { return "success" }' },
  }, undefined)
  assert.equal(tested.ok, true)
  assert.equal(tested.value.status, 'ok')
  assert.equal(tested.value.values[0].color, 'success')

  const rejected = await handler('test', {
    def: { id: 'sys-ip', script: 'async function (ctx) { return "changed" }' },
  }, undefined)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error.code, 'builtin-readonly')
})

test('layout saves and reports revision conflicts', async () => {
  const { handler } = harness()
  const initial = await handler('layout', {}, undefined)
  const layout = { version: 1, zones: defaultZones(), cards: [] }
  const saved = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(saved.ok, true)
  assert.equal(saved.value.conflict, false)
  const conflict = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(conflict.ok, true)
  assert.equal(conflict.value.conflict, true)
})

test('credentials describe, set and unset only the reference', async () => {
  const { handler, vault } = harness()
  const before = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(before.value.configured, false)
  await handler('credential/set', { ref: 'IC_DEMO', value: 's3cret' }, undefined)
  assert.equal(vault.get('IC_DEMO'), 's3cret')
  const after = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(after.value.configured, true)
  assert.equal(after.value.masked, '****')
  await handler('credential/unset', { ref: 'IC_DEMO' }, undefined)
  assert.equal(vault.has('IC_DEMO'), false)
})

test('deleting a platform reports cross-platform references and leaves consumers unconfigured', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('platform/define', {
    platform: {
      id: 'other', label: 'Other',
      params: [{
        key: 'mirror', label: 'Mirror', type: 'script',
        script: 'async function (ctx) { if (ctx.platforms.demo === undefined) { const error = new Error("platform missing"); error.name = "unknown-platform"; error.code = "unknown-platform"; throw error } return String(await ctx.platforms.demo.params.region) }',
      }],
    },
  }, undefined)
  await handler('define', {
    def: {
      id: 'cross', label: 'Cross', platform: 'other',
      script: 'async function (ctx) { if (ctx.platforms.demo === undefined) { const error = new Error("platform missing"); error.name = "unknown-platform"; error.code = "unknown-platform"; throw error } return String(await ctx.platforms.demo.params.region) }',
      display: { type: 'text' },
    },
  }, undefined)
  const removed = await handler('platform/delete', { id: 'demo' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.affectedParams, 1)
  assert.equal(removed.value.affectedItems, 1)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'cross')
  assert.equal(metric.status, 'unconfigured')
})

test('Node value definitions save, test and refresh through the normal handlers', async () => {
  const { handler, store } = harness()
  const draft = {
    id: 'node-version', label: 'Node version', platform: 'system',
    script: 'async function (ctx, node) { return process.version }',
    display: { type: 'text' }, refresh: { intervalSec: 300 },
  }
  const defined = await handler('define', { def: draft }, undefined)
  assert.equal(defined.ok, true)
  assert.equal(Object.prototype.hasOwnProperty.call(store.defs.at(-1), 'scriptRuntime'), false)
  const tested = await handler('test', { def: draft }, undefined)
  assert.equal(tested.ok, true)
  assert.equal(tested.value.status, 'ok')
  assert.match(tested.value.values[0].value, /^v\d+\.\d+\.\d+/)
  const refreshed = await handler('refresh', { force: true, metrics: [draft.id] }, undefined)
  assert.equal(refreshed.ok, true)
  const metric = refreshed.value.metrics.find(entry => entry.id === draft.id)
  assert.equal(metric.status, 'ok')
  assert.match(metric.value, /^v\d+\.\d+\.\d+/)
})

test('invalid Node syntax is rejected before a definition is stored', async () => {
  const { handler, store } = harness()
  const failed = await handler('define', {
    def: {
      id: 'node-bad', label: 'Bad Node', platform: 'system',
      script: 'async function (ctx, node) { return ( }',
      display: { type: 'text' },
    },
  }, undefined)
  assert.equal(failed.ok, false)
  assert.equal(failed.error.details.field, 'script')
  assert.equal(store.defs.some(def => def.id === 'node-bad'), false)
})

test('a built-in color override can use the node argument without a schema field', async () => {
  const { handler, store } = harness()
  const colorScript = 'async function (value, ctx, node) { return typeof node.process === "object" ? "success" : "default" }'
  const updated = await handler('update', {
    id: 'dsh-node',
    def: { id: 'dsh-node', colorScript },
  }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(store.builtinColors['dsh-node'], colorScript)
  const refreshed = await handler('refresh', { force: true, metrics: ['dsh-node'] }, undefined)
  const metric = refreshed.value.metrics.find(entry => entry.id === 'dsh-node')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.color, 'success')
})
