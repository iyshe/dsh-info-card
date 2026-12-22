import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply } from '../src/index.ts'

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

async function createAppliedHost() {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-integration-'))
  const tools = new Map()
  const skills = []
  const approvalRequests = []
  let route
  const vault = new Map()
  const credentials = {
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
  }
  const toolService = {
    register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) },
  }
  const skillService = {
    register(skill) { skills.push(skill); return () => {} },
  }
  const approvalService = {
    async request(request) { approvalRequests.push(request); return 'allowed-once' },
  }
  const sub = {
    get(name) {
      if (name === 'tools') return toolService
      if (name === 'skills') return skillService
      if (name === 'approval') return approvalService
      return undefined
    },
    effect(fn) { return fn() },
    webServer: {
      register(definition) { route = definition; return () => {} },
    },
    connection: {},
  }
  const ctx = {
    get(name) {
      if (name === 'credentials') return credentials
      return undefined
    },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer', 'connection'])
      callback(sub)
    },
  }
  await apply(ctx, { dataDir: dir })
  assert.ok(route, 'the panel route was registered')
  return { dir, tools, skills, approvalRequests, route, vault }
}

async function tool(host, name, args, callId = 'integration-call') {
  const definition = host.tools.get(name)
  assert.ok(definition, `tool ${name} is registered`)
  return await definition.execute(args, {
    agent: { id: 'integration-agent' },
    callId,
    signal: new AbortController().signal,
  })
}

test('a full Agent lifecycle uses the real store/handlers and the panel sees the same final state', async () => {
  const host = await createAppliedHost()
  assert.deepEqual([...host.tools.keys()].sort(), [
    'info_card_card',
    'info_card_catalog',
    'info_card_metadata',
    'info_card_platform',
    'info_card_test_metadata',
  ])
  assert.equal(host.skills.length, 1)
  assert.equal(host.skills[0].name, 'manage-info-cards')

  const started = await tool(host, 'info_card_catalog', {})
  assert.equal(typeof started.catalogRevision, 'number')
  assert.ok(started.platforms.some(platform => platform.id === 'wttr'))
  assert.ok(started.cards.some(card => card.id === 'card-default'))

  const secret = 'integration-secret-value-never-echoed'
  const createdPlatform = await tool(host, 'info_card_platform', {
    action: 'create',
    platform: {
      id: 'demo', label: 'Demo',
      params: [
        { key: 'region', label: 'Region', type: 'text', value: 'cn' },
        { key: 'token', label: 'Token', type: 'secret', ref: 'IC_INTEGRATION_TOKEN' },
      ],
    },
  })
  assert.equal(createdPlatform.platform.id, 'demo')
  assert.equal(JSON.stringify(createdPlatform).includes(secret), false)

  const def = {
    id: 'demo-metric', label: 'Demo metric', platform: 'demo',
    display: { type: 'text' },
    refresh: { intervalSec: 300 },
    script: 'async function (ctx) { return String(await ctx.params.token).length > 0 ? "configured" : "missing" }',
  }
  const failedProbe = await tool(host, 'info_card_test_metadata', { def }, 'failed-probe')
  assert.notEqual(failedProbe.status, 'ok')
  assert.notEqual(failedProbe.error, null)

  const credentialSet = await post(host.route, 'credential/set', { ref: 'IC_INTEGRATION_TOKEN', value: secret })
  assert.equal(credentialSet.body.ok, true)
  host.vault.set('IC_INTEGRATION_TOKEN', secret)

  const passedProbe = await tool(host, 'info_card_test_metadata', { def }, 'passed-probe')
  assert.equal(passedProbe.status, 'ok')
  assert.equal(passedProbe.values[0].value, 'configured')
  assert.equal(JSON.stringify(passedProbe).includes(secret), false)

  const createdMetadata = await tool(host, 'info_card_metadata', { action: 'create', def })
  assert.equal(createdMetadata.def.id, 'demo-metric')
  const createdCard = await tool(host, 'info_card_card', {
    action: 'create',
    card: { label: 'Integration card', rows: [{ cells: [{ metric: 'demo-metric', label: 'Token state' }] }] },
  })
  assert.match(createdCard.card.id, /^c[0-9a-f]+$/)

  const platformDetail = await tool(host, 'info_card_catalog', { kind: 'platform', id: 'demo' })
  assert.equal(JSON.stringify(platformDetail).includes(secret), false)
  assert.equal('value' in platformDetail.item.params.find(param => param.key === 'token'), false)
  const updatedPlatform = await tool(host, 'info_card_platform', {
    action: 'update', id: 'demo', platform: { ...platformDetail.item, label: 'Demo updated' },
  })
  assert.equal(updatedPlatform.platform.label, 'Demo updated')

  const metadataDetail = await tool(host, 'info_card_catalog', { kind: 'metadata', id: 'demo-metric' })
  const updatedMetadata = await tool(host, 'info_card_metadata', {
    action: 'update', id: 'demo-metric',
    def: { ...metadataDetail.item, label: 'Demo metric updated', refresh: { intervalSec: 60 } },
  })
  assert.equal(updatedMetadata.def.label, 'Demo metric updated')
  assert.equal(updatedMetadata.def.refresh.intervalSec, 60)

  const cardDetail = await tool(host, 'info_card_catalog', { kind: 'card', id: createdCard.card.id })
  const updatedCard = await tool(host, 'info_card_card', {
    action: 'update', id: createdCard.card.id, card: { ...cardDetail.item, label: 'Integration card updated' },
  })
  assert.equal(updatedCard.card.label, 'Integration card updated')

  const definitions = await post(host.route, 'definitions', { locale: 'en' })
  assert.equal(definitions.status, 200)
  assert.equal(definitions.body.ok, true)
  const panelMetric = definitions.body.value.defs.find(item => item.id === 'demo-metric')
  assert.equal(panelMetric.label, 'Demo metric updated')
  assert.equal(panelMetric.refresh.intervalSec, 60)
  const panelPlatform = definitions.body.value.platforms.find(item => item.id === 'demo')
  assert.equal(panelPlatform.label, 'Demo updated')
  assert.equal(panelPlatform.params.find(param => param.key === 'token').value, undefined)
  assert.equal(JSON.stringify(definitions.body).includes(secret), false)
  assert.equal(definitions.body.value.catalogRevision, (await tool(host, 'info_card_catalog', {})).catalogRevision)

  const layoutResponse = await post(host.route, 'layout', {})
  const diskLayout = JSON.parse(readFileSync(join(host.dir, 'layout.json'), 'utf8'))
  assert.deepEqual(layoutResponse.body.value.layout.cards, diskLayout.cards)
  assert.ok(layoutResponse.body.value.layout.cards.some(card => card.id === createdCard.card.id && card.label === 'Integration card updated'))

  const onDisk = JSON.parse(readFileSync(join(host.dir, 'metrics.json'), 'utf8'))
  assert.equal(onDisk.defs.find(def => def.id === 'demo-metric').label, 'Demo metric updated')
  assert.equal(onDisk.platforms.find(platform => platform.id === 'demo').label, 'Demo updated')
  assert.equal(JSON.stringify(onDisk).includes(secret), false)
  assert.equal(onDisk.secretRefs.includes('IC_INTEGRATION_TOKEN'), true)

  const refreshed = await post(host.route, 'refresh', { force: true, metrics: ['demo-metric'], locale: 'en' })
  assert.equal(refreshed.body.ok, true)
  const refreshedMetric = refreshed.body.value.metrics.find(item => item.id === 'demo-metric')
  assert.equal(refreshedMetric.status, 'ok')
  assert.equal(refreshedMetric.value, 'configured')

  const removedCard = await tool(host, 'info_card_card', { action: 'delete', id: createdCard.card.id })
  assert.equal(removedCard.removed, createdCard.card.id)
  const removedMetadata = await tool(host, 'info_card_metadata', { action: 'delete', id: 'demo-metric' })
  assert.equal(removedMetadata.removed, 'demo-metric')
  const removedPlatform = await tool(host, 'info_card_platform', { action: 'delete', id: 'demo' })
  assert.equal(removedPlatform.removed, 'demo')

  assert.equal(host.approvalRequests.length, 3)
  assert.deepEqual(host.approvalRequests.map(request => request.toolName), [
    'info_card_card', 'info_card_metadata', 'info_card_platform',
  ])
  const afterDefinitions = await post(host.route, 'definitions', { locale: 'en' })
  assert.equal(afterDefinitions.body.value.defs.some(item => item.id === 'demo-metric'), false)
  assert.equal(afterDefinitions.body.value.platforms.some(item => item.id === 'demo'), false)
  const afterLayout = JSON.parse(readFileSync(join(host.dir, 'layout.json'), 'utf8'))
  assert.equal(afterLayout.cards.some(card => card.id === createdCard.card.id), false)
  const afterCatalog = await tool(host, 'info_card_catalog', {})
  assert.equal(afterCatalog.metadata.some(item => item.id === 'demo-metric'), false)
  assert.equal(afterCatalog.platforms.some(item => item.id === 'demo'), false)
  assert.equal(JSON.stringify(afterDefinitions.body).includes(secret), false)
  assert.equal(JSON.stringify(afterCatalog).includes(secret), false)
})

test('apply still loads the panel route when tools and skills services are absent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-integration-no-tools-'))
  let route
  const sub = {
    get() { return undefined },
    effect(fn) { return fn() },
    webServer: { register(definition) { route = definition; return () => {} } },
    connection: {},
  }
  const ctx = {
    get() { return undefined },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer', 'connection'])
      callback(sub)
    },
  }
  await apply(ctx, { dataDir: dir })
  assert.ok(route, 'the panel route is still registered without a tools service')
  const ping = await post(route, 'ping', {})
  assert.equal(ping.status, 200)
  assert.equal(ping.body.ok, true)
})
