import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'

const host = await import('../lib/index.js')

test('the built Host entry exports its inject list and apply', () => {
  assert.deepEqual(host.inject, ['webServer', 'connection'])
  assert.equal(typeof host.apply, 'function')
})

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'info-card-host-preset-'))
}

async function applyHost(dir) {
  let inject
  const ctx = {
    get() { return undefined },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer', 'connection'])
      inject = callback
    },
  }
  await host.apply(ctx, { dataDir: dir })
  assert.equal(typeof inject, 'function')
  let route
  inject({
    effect(fn) { return fn() },
    webServer: {
      register(definition) {
        route = definition
        return () => {}
      },
    },
    connection: {},
  })
  assert.ok(route)
  return route
}

function post(route, endpoint, payload = {}) {
  const request = Readable.from([Buffer.from(JSON.stringify(payload))])
  request.method = 'POST'
  request.url = `/info-card/${endpoint}`
  request.headers = { 'content-type': 'application/json' }
  return new Promise((resolve, reject) => {
    const response = {
      statusCode: undefined,
      writeHead(code) { this.statusCode = code },
      end(chunk) {
        try {
          resolve({ status: this.statusCode, body: JSON.parse(String(chunk ?? '{}')) })
        } catch (error) {
          reject(error)
        }
      },
    }
    Promise.resolve(route.handler(request, response, { principal: { kind: 'owner' }, signal: undefined })).catch(reject)
  })
}

test('the Host entry installs the weather preset before the panel route answers', async () => {
  const dir = tempDir()
  const route = await applyHost(dir)
  const written = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(written.appliedPresets.wttr.outcome, 'seeded')
  assert.equal(written.platforms.find(platform => platform.id === 'wttr').preset, 'wttr')
  assert.equal(written.defs.filter(def => def.platform === 'wttr').length, 7)

  const result = await post(route, 'definitions', { locale: 'zh-CN' })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  const platform = result.body.value.platforms.find(entry => entry.id === 'wttr')
  assert.equal(platform.builtin, false)
  assert.equal(platform.preset, 'wttr')
  const weatherDefs = result.body.value.defs.filter(def => def.platform === 'wttr')
  assert.equal(weatherDefs.length, 7)
  assert.ok(weatherDefs.every(def => def.locked !== true))
})

test('an upgrade without weather seeds once and keeps later user edits', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ version: 7, platforms: [], defs: [] }))
  await applyHost(dir)
  const store = new MetricsStore(dir)
  assert.equal(store.platforms.filter(platform => platform.id === 'wttr').length, 1)
  assert.equal(store.defs.length, 7)
  const edited = store.platforms.find(platform => platform.id === 'wttr')
  edited.label = '我的天气'
  edited.params[0].value = '上海'
  store.updatePlatform('wttr', edited)

  await applyHost(dir)
  const reloaded = new MetricsStore(dir)
  assert.equal(reloaded.platforms.filter(platform => platform.id === 'wttr').length, 1)
  assert.equal(reloaded.platforms.find(platform => platform.id === 'wttr').label, '我的天气')
  assert.equal(reloaded.platforms.find(platform => platform.id === 'wttr').params[0].value, '上海')
  assert.equal(reloaded.defs.length, 7)
  assert.equal(reloaded.appliedPresets.wttr.outcome, 'seeded')
})

test('a deleted preset platform is not recreated on the next Host startup', async () => {
  const dir = tempDir()
  await applyHost(dir)
  const store = new MetricsStore(dir)
  store.removePlatform('wttr')
  await applyHost(dir)
  const after = new MetricsStore(dir)
  assert.equal(after.platforms.some(platform => platform.id === 'wttr'), false)
  assert.equal(after.defs.filter(def => def.platform === 'wttr').length, 7)
  assert.equal(after.appliedPresets.wttr.outcome, 'seeded')
})

test('an existing custom wttr platform is only recorded and stays custom', async () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  store.definePlatform({
    id: 'wttr',
    label: 'Mine',
    params: [{ key: 'city', label: 'City', type: 'text', value: 'Paris' }],
  })
  await applyHost(dir)
  const after = new MetricsStore(dir)
  assert.deepEqual(after.platforms.map(platform => platform.id), ['wttr'])
  assert.equal(after.platforms[0].label, 'Mine')
  assert.equal('preset' in after.platforms[0], false)
  assert.equal(after.defs.length, 0)
  assert.equal(after.appliedPresets.wttr.outcome, 'existing')
})
