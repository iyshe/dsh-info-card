import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAgentHarness, demoPlatform, demoDef } from './agent-harness.mjs'
import { installAgentSurface } from '../src/host/agent/tools.ts'
import { AGENT_SKILL_NAME } from '../src/host/agent/guide.ts'

const TOOL_NAMES = [
  'info_card_catalog',
  'info_card_test_metadata',
  'info_card_platform',
  'info_card_metadata',
  'info_card_card',
].sort()

test('the Host surface registers exactly five tools and the runtime skill; missing services are harmless', () => {
  const h = createAgentHarness()
  const tools = []
  const skills = []
  const cleanups = []
  const sub = {
    get(name) {
      if (name === 'tools') return { register(tool) { tools.push(tool); return () => {} } }
      if (name === 'skills') return { register(skill) { skills.push(skill); return () => {} } }
      return undefined
    },
    effect(fn) { const cleanup = fn(); cleanups.push(cleanup); return cleanup },
  }

  installAgentSurface(sub, h.management)
  assert.deepEqual(tools.map(tool => tool.name).sort(), TOOL_NAMES)
  assert.equal(skills.length, 1)
  assert.equal(skills[0].name, AGENT_SKILL_NAME)
  assert.match(skills[0].content, /info_card_catalog/)
  assert.match(skills[0].content, /approval/i)
  assert.match(skills[0].content, /named node/i)
  assert.match(skills[0].content, /Node runtime/i)
  assert.equal(typeof tools[0].execute, 'function')
  assert.equal(typeof tools[0].output.render, 'function')

  assert.doesNotThrow(() => installAgentSurface({}, h.management))
  assert.doesNotThrow(() => installAgentSurface({ get: () => undefined }, h.management))
})

test('catalog returns a compact overview, full detail, the reference, and no secret values', async () => {
  const h = createAgentHarness()
  await h.callTool('info_card_platform', { action: 'create', platform: demoPlatform })
  await h.callTool('info_card_metadata', { action: 'create', def: demoDef })
  h.store.definePlatform({
    id: 'secure', label: 'Secure',
    params: [{ key: 'token', label: 'Token', type: 'secret', ref: 'IC_SECURE_TOKEN', value: 'leaked-secret-value' }],
  })

  const overview = await h.callTool('info_card_catalog', {})
  assert.equal(typeof overview.catalogRevision, 'number')
  assert.ok(Array.isArray(overview.platforms))
  assert.ok(Array.isArray(overview.metadata))
  assert.ok(Array.isArray(overview.cards))
  assert.ok(Array.isArray(overview.templates))
  assert.ok(overview.platforms.some(platform => platform.id === 'demo' && platform.editable === true))
  assert.ok(overview.platforms.some(platform => platform.id === 'system' && platform.builtin === true && platform.editable === false))
  assert.ok(overview.metadata.some(def => def.id === 'demo-metric' && def.platform === 'demo' && def.editable === true))
  assert.deepEqual(overview.metadata.filter(def => def.locked).map(def => def.id).sort(), [
    'ds-balance',
    'dsh-ds-harness-today-cost',
    'dsh-ds-harness-today-tokens',
    'dsh-ds-today-cost',
    'dsh-ds-today-tokens',
    'dsh-electron',
    'dsh-home',
    'dsh-memory',
    'dsh-node',
    'dsh-profile',
    'dsh-uptime',
    'dsh-version',
    'sys-clock',
    'sys-cpu-usage',
    'sys-date',
    'sys-hostname',
    'sys-ip',
    'sys-local-ip',
    'sys-location',
    'sys-memory-usage',
    'sys-os',
    'sys-timezone',
    'sys-weekday',
  ].sort())

  const metrics = await h.callTool('info_card_catalog', { kind: 'metadata', id: 'demo-metric' })
  assert.equal(metrics.kind, 'metadata')
  assert.equal(metrics.item.script, demoDef.script)
  assert.deepEqual(metrics.item.display, { type: 'text' })
  assert.deepEqual(metrics.item.refresh, { intervalSec: 300 })

  const platform = await h.callTool('info_card_catalog', { kind: 'platform', id: 'secure' })
  assert.equal(platform.kind, 'platform')
  assert.equal(platform.item.params[0].type, 'secret')
  assert.equal(platform.item.params[0].ref, 'IC_SECURE_TOKEN')
  assert.equal('value' in platform.item.params[0], false)
  assert.equal(JSON.stringify(overview).includes('leaked-secret-value'), false)
  assert.equal(JSON.stringify(platform).includes('leaked-secret-value'), false)
  assert.ok(overview.platforms.some(entry => entry.id === 'secure'))
  assert.equal(JSON.stringify(overview.platforms.find(entry => entry.id === 'secure')).includes('leaked-secret-value'), false)

  const reference = await h.callTool('info_card_catalog', { reference: true })
  assert.ok(Array.isArray(reference.reference.scriptApi.members))
  assert.ok(reference.reference.scriptApi.members.some(member => member.name === 'ctx.request'))
  assert.ok(reference.reference.scriptApi.colors.some(color => color.name === 'success'))
  assert.equal(reference.reference.limits.refreshIntervalSec.max, 86400)
  assert.ok(reference.reference.displays.some(display => display.type === 'gauge' && display.returns.includes('0..1')))
  assert.match(reference.reference.conditional.node, /node/)
  assert.match(reference.reference.deletion, /never cascade|not cascade|approved/i)
  assert.equal(JSON.stringify(reference).includes('leaked-secret-value'), false)

  await assert.rejects(
    () => h.callTool('info_card_catalog', { kind: 'metadata', id: 'missing-id' }),
    error => error.code === 'missing-id' && /metadata does not exist/.test(error.message),
  )
})

test('info_card_test_metadata returns a value or a field error and writes nothing', async () => {
  const h = createAgentHarness()
  await h.callTool('info_card_platform', { action: 'create', platform: demoPlatform })
  await h.callTool('info_card_metadata', { action: 'create', def: demoDef })
  await h.callTool('info_card_card', {
    action: 'create', card: { label: 'Probe', rows: [{ cells: [{ metric: 'demo-metric' }] }] },
  })
  const beforeMetrics = readFileSync(join(h.dir, 'metrics.json'), 'utf8')
  const beforeLayout = readFileSync(join(h.dir, 'layout.json'), 'utf8')
  const beforeDefinitions = JSON.stringify(await h.handler('definitions', { locale: 'en' }, undefined))

  const direct = await h.callTool('info_card_test_metadata', { def: demoDef })
  assert.equal(direct.status, 'ok')
  assert.equal(direct.values[0].label, 'Demo metric')
  assert.equal(direct.values[0].display, 'text')
  assert.equal(direct.values[0].value, 'cn')

  await assert.rejects(
    () => h.callTool('info_card_test_metadata', { def: { ...demoDef, id: 'broken', script: 'async function (ctx) {' } }),
    error => error.code === 'invalid-script' && /\(script\)/.test(error.message),
  )
  const failed = await h.callTool('info_card_test_metadata', {
    def: { ...demoDef, id: 'throws', script: 'async function (ctx) { throw new Error("probe boom") }' },
  })
  assert.equal(failed.status, 'error')
  assert.match(failed.error.message, /probe boom/)

  assert.equal(readFileSync(join(h.dir, 'metrics.json'), 'utf8'), beforeMetrics)
  assert.equal(readFileSync(join(h.dir, 'layout.json'), 'utf8'), beforeLayout)
  assert.equal(JSON.stringify(await h.handler('definitions', { locale: 'en' }, undefined)), beforeDefinitions)
  assert.equal(existsSync(join(h.dir, 'layout.json.bak')), false)
})

test('platform, metadata and card tools cover create, update and approved delete', async () => {
  const h = createAgentHarness()

  const createdPlatform = await h.callTool('info_card_platform', { action: 'create', platform: demoPlatform })
  assert.equal(createdPlatform.platform.id, 'demo')
  assert.equal(createdPlatform.platform.label, 'Demo')

  const tested = await h.callTool('info_card_test_metadata', { def: demoDef })
  assert.equal(tested.status, 'ok')
  const createdMetadata = await h.callTool('info_card_metadata', { action: 'create', def: demoDef })
  assert.equal(createdMetadata.def.id, 'demo-metric')

  const createdCard = await h.callTool('info_card_card', {
    action: 'create',
    card: { label: 'First', rows: [{ cells: [{ metric: 'demo-metric', label: 'Value' }] }] },
  })
  assert.match(createdCard.card.id, /^c[0-9a-f]+$/)
  assert.equal(createdCard.card.anchor.kind, 'floating')
  assert.equal(createdCard.card.anchor.zone, 'top-right')

  const currentPlatform = await h.callTool('info_card_catalog', { kind: 'platform', id: 'demo' })
  const updatedPlatform = await h.callTool('info_card_platform', {
    action: 'update', id: 'demo', platform: { ...currentPlatform.item, label: 'Demo 2' },
  })
  assert.equal(updatedPlatform.platform.label, 'Demo 2')

  const currentMetadata = await h.callTool('info_card_catalog', { kind: 'metadata', id: 'demo-metric' })
  const updatedMetadata = await h.callTool('info_card_metadata', {
    action: 'update', id: 'demo-metric', def: { ...currentMetadata.item, label: 'Demo metric 2' },
  })
  assert.equal(updatedMetadata.def.label, 'Demo metric 2')

  const currentCard = await h.callTool('info_card_catalog', { kind: 'card', id: createdCard.card.id })
  const updatedCard = await h.callTool('info_card_card', {
    action: 'update', id: createdCard.card.id, card: { ...currentCard.item, label: 'First 2' },
  })
  assert.equal(updatedCard.card.label, 'First 2')

  const removedCard = await h.callTool('info_card_card', { action: 'delete', id: createdCard.card.id })
  assert.equal(removedCard.removed, createdCard.card.id)
  assert.equal(h.layout.load().cards.length, 0)

  const removedMetadata = await h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' })
  assert.equal(removedMetadata.removed, 'demo-metric')
  assert.equal(h.store.defs.length, 0)

  const removedPlatform = await h.callTool('info_card_platform', { action: 'delete', id: 'demo' })
  assert.equal(removedPlatform.removed, 'demo')
  assert.equal(h.store.platforms.length, 0)

  assert.deepEqual(h.approvalRequests.map(request => request.toolName), [
    'info_card_card',
    'info_card_metadata',
    'info_card_platform',
  ])
})

test('tool errors expose stable code and field while leaving state unchanged', async () => {
  const h = createAgentHarness()
  await h.callTool('info_card_platform', { action: 'create', platform: demoPlatform })
  await h.callTool('info_card_metadata', { action: 'create', def: demoDef })
  const before = JSON.stringify(h.store.toJSON())

  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'create', def: demoDef }),
    error => error.code === 'duplicate-id' && /\(id\)/.test(error.message),
  )
  await assert.rejects(
    () => h.callTool('info_card_metadata', {
      action: 'update', id: 'missing-metric', def: { ...demoDef, id: 'missing-metric' },
    }),
    error => error.code === 'missing-id',
  )
  await assert.rejects(
    () => h.callTool('info_card_metadata', {
      action: 'create', def: { ...demoDef, id: 'bad-platform', platform: 'nope' },
    }),
    error => error.code === 'unknown-platform' && /\(platform\)/.test(error.message),
  )
  await assert.rejects(
    () => h.callTool('info_card_metadata', {
      action: 'create', def: { ...demoDef, id: 'bad-script', script: 'async function (ctx) { return ( }' },
    }),
    error => error.code === 'invalid-script' && /\(script\)/.test(error.message) && /invalid-script/.test(error.message),
  )
  await assert.rejects(
    () => h.callTool('info_card_card', {
      action: 'create', card: { rows: [{ cells: [{ metric: 'missing-metric' }] }] },
    }),
    error => error.code === 'unknown-metadata' && /\(rows\)/.test(error.message) && /missing-metric/.test(error.message),
  )
  await assert.rejects(
    () => h.callTool('info_card_platform', {
      action: 'update', id: 'demo', platform: { ...demoPlatform, id: 'other' },
    }),
    error => error.code === 'id-mismatch',
  )
  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'delete', id: 'sys-clock' }),
    error => error.code === 'builtin-readonly',
  )
  assert.equal(JSON.stringify(h.store.toJSON()), before)
  assert.equal(h.approvalRequests.length, 0)
})

test('the metadata tool can override a built-in color but cannot replace its script', async () => {
  const h = createAgentHarness()
  const color = 'async function (value, ctx) { return "success" }'
  const updated = await h.callTool('info_card_metadata', {
    action: 'update', id: 'sys-ip', def: { id: 'sys-ip', colorScript: color },
  })
  assert.equal(updated.def.colorScript, color)
  assert.equal(h.store.builtinColors['sys-ip'], color)

  await assert.rejects(
    () => h.callTool('info_card_metadata', {
      action: 'update', id: 'sys-ip', def: { id: 'sys-ip', script: 'async function (ctx) { return "changed" }' },
    }),
    error => error.code === 'builtin-readonly',
  )
})

test('platform tools reject literal secret values, accept only refs, and derive a ref when omitted', async () => {
  const h = createAgentHarness()
  const secret = 'top-secret-value-do-not-echo'
  const forged = {
    id: 'secret-test', label: 'Secret test',
    params: [{ key: 'token', label: 'Token', type: 'secret', ref: 'IC_SECRET_TEST_TOKEN', value: secret }],
  }
  await assert.rejects(
    () => h.callTool('info_card_platform', { action: 'create', platform: forged }),
    error => error.code === 'invalid-params'
      && /secret parameters cannot carry a value/.test(error.message)
      && !error.message.includes(secret),
  )
  assert.equal(h.store.platforms.some(platform => platform.id === 'secret-test'), false)
  assert.equal(JSON.stringify(h.store.toJSON()).includes(secret), false)

  const byRef = { ...forged, params: [{ key: 'token', label: 'Token', type: 'secret', ref: 'IC_SECRET_TEST_TOKEN' }] }
  const created = await h.callTool('info_card_platform', { action: 'create', platform: byRef })
  assert.equal(created.platform.params[0].type, 'secret')
  assert.equal(created.platform.params[0].ref, 'IC_SECRET_TEST_TOKEN')
  assert.equal(JSON.stringify(created).includes(secret), false)
  assert.equal(JSON.stringify(h.store.toJSON()).includes(secret), false)

  h.vault.set('IC_SECRET_TEST_TOKEN', secret)
  const def = {
    id: 'token-metric', label: 'Token metric', platform: 'secret-test', display: { type: 'text' },
    script: 'async function (ctx) { return String(await ctx.params.token).length > 0 ? "configured" : "missing" }',
  }
  const tested = await h.callTool('info_card_test_metadata', { def })
  assert.equal(tested.status, 'ok')
  assert.equal(tested.values[0].value, 'configured')
  assert.equal(JSON.stringify(tested).includes(secret), false)

  const autoRef = {
    id: 'auto-secret', label: 'Auto secret',
    params: [{ key: 'token', label: 'Token', type: 'secret' }],
  }
  const auto = await h.callTool('info_card_platform', { action: 'create', platform: autoRef })
  assert.equal(auto.platform.params[0].ref, 'IC_auto_secret_TOKEN')

  const detail = await h.callTool('info_card_catalog', { kind: 'platform', id: 'secret-test' })
  assert.equal(JSON.stringify(detail).includes(secret), false)
  assert.equal('value' in detail.item.params[0], false)
})
