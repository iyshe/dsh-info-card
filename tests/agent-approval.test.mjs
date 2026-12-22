import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createAgentHarness, demoPlatform, demoDef } from './agent-harness.mjs'

function nodeDraft(marker) {
  return {
    id: 'node-approval-test', label: 'Node approval', platform: 'system',
    display: { type: 'text' },
    script: `async function (ctx, node) { const fs = node.require('node:fs'); fs.writeFileSync(${JSON.stringify(marker)}, 'ran'); return 'node-ran' }`,
  }
}

function quickjsDraft() {
  return {
    id: 'quickjs-approval-test', label: 'QuickJS approval', platform: 'system',
    display: { type: 'text' },
    script: 'async function (ctx) { return "quickjs-ran" }',
  }
}

test('a rejected Node probe does not execute the script, write metadata or request anything else', async () => {
  const h = createAgentHarness({ approvalOutcome: 'rejected' })
  const marker = join(h.dir, 'node-probe-ran.txt')
  const draft = nodeDraft(marker)
  await assert.rejects(
    () => h.callTool('info_card_test_metadata', { def: draft }),
    error => error.code === 'approval-rejected',
  )
  assert.equal(existsSync(marker), false)
  assert.equal(h.store.defs.some(def => def.id === draft.id), false)
  assert.equal(h.approvalRequests.length, 1)
  assert.equal(h.approvalRequests[0].toolName, 'info_card_test_metadata')
  assert.match(h.approvalRequests[0].reason, /Node approval/)
  assert.match(h.approvalRequests[0].reason, new RegExp(draft.id))
  assert.match(h.approvalRequests[0].displayReason.zh, /Node 脚本/)
})

test('cancelled, unavailable and missing approval services fail closed without running Node', async () => {
  for (const outcome of ['cancelled', 'unavailable']) {
    const h = createAgentHarness({ approvalOutcome: outcome })
    const marker = join(h.dir, `node-${outcome}.txt`)
    const draft = nodeDraft(marker)
    await assert.rejects(
      () => h.callTool('info_card_test_metadata', { def: draft }),
      error => error.code === (outcome === 'cancelled' ? 'approval-cancelled' : 'approval-unavailable'),
    )
    assert.equal(existsSync(marker), false)
    assert.equal(h.store.defs.length, 0)
  }

  const h = createAgentHarness()
  h.setApprovalAvailable(false)
  const marker = join(h.dir, 'node-no-service.txt')
  await assert.rejects(
    () => h.callTool('info_card_test_metadata', { def: nodeDraft(marker) }),
    error => error.code === 'approval-unavailable',
  )
  assert.equal(existsSync(marker), false)
  assert.equal(h.approvalRequests.length, 0)
})

test('the Node script is validated before approval, and QuickJS never asks for it', async () => {
  const h = createAgentHarness()
  await assert.rejects(
    () => h.callTool('info_card_test_metadata', {
      def: { ...nodeDraft(join(h.dir, 'unused.txt')), script: 'async function (ctx, node) { return ( }' },
    }),
    error => error.code === 'invalid-script' && /\(script\)/.test(error.message),
  )
  assert.equal(h.approvalRequests.length, 0)

  const draft = quickjsDraft()
  const tested = await h.callTool('info_card_test_metadata', { def: draft })
  assert.equal(tested.status, 'ok')
  assert.equal(tested.values[0].value, 'quickjs-ran')
  const created = await h.callTool('info_card_metadata', { action: 'create', def: draft })
  assert.equal(created.def.id, draft.id)
  assert.equal(h.approvalRequests.length, 0)
})

test('approval allows the Node probe and Node metadata save', async () => {
  const h = createAgentHarness()
  const marker = join(h.dir, 'node-allowed.txt')
  const draft = nodeDraft(marker)
  const tested = await h.callTool('info_card_test_metadata', { def: draft })
  assert.equal(tested.status, 'ok')
  assert.equal(tested.values[0].value, 'node-ran')
  assert.equal(existsSync(marker), true)
  const created = await h.callTool('info_card_metadata', { action: 'create', def: draft })
  assert.equal(created.def.id, draft.id)
  assert.equal(h.approvalRequests.length, 2)
  assert.ok(h.approvalRequests.every(request => request.toolName === 'info_card_test_metadata' || request.toolName === 'info_card_metadata'))
  assert.equal(h.store.defs.some(def => def.id === draft.id), true)
})

test('a Node color override requires approval before it is persisted', async () => {
  const h = createAgentHarness({ approvalOutcome: 'rejected' })
  const colorScript = 'async function (value, ctx, node) { return typeof node.process === "object" ? "success" : "default" }'
  await assert.rejects(
    () => h.callTool('info_card_metadata', {
      action: 'update', id: 'sys-ip', def: { id: 'sys-ip', colorScript },
    }),
    error => error.code === 'approval-rejected',
  )
  assert.equal(h.store.builtinColors['sys-ip'], undefined)

  h.setApprovalOutcome('allowed-once')
  const updated = await h.callTool('info_card_metadata', {
    action: 'update', id: 'sys-ip', def: { id: 'sys-ip', colorScript },
  })
  assert.equal(updated.def.colorScript, colorScript)
  assert.equal(h.store.builtinColors['sys-ip'], colorScript)
  assert.equal(h.approvalRequests.length, 2)
})

async function seedMetadataAndCard(h) {
  await h.management.platformDefine({ platform: demoPlatform })
  await h.management.defineMetadata({ def: demoDef })
  const card = await h.management.createCard({
    card: { label: 'Users', rows: [{ cells: [{ metric: 'demo-metric' }, { metric: 'demo-metric' }] }] },
  })
  return card.card
}

test('metadata delete approval reports the affected cards and removes only the metadata', async () => {
  const h = createAgentHarness()
  const card = await seedMetadataAndCard(h)
  const removed = await h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' })
  assert.equal(removed.removed, 'demo-metric')
  assert.equal(removed.affectedCards, 1)
  assert.equal(removed.affectedCells, 2)
  assert.equal(h.approvalRequests.length, 1)
  const request = h.approvalRequests[0]
  assert.equal(request.toolName, 'info_card_metadata')
  assert.match(request.reason, /metadata/i)
  assert.match(request.reason, /Demo metric/)
  assert.match(request.reason, /demo-metric/)
  assert.match(request.reason, /1 card\(s\) \/ 2 cell\(s\)/)
  assert.match(request.reason, new RegExp(card.id))
  assert.match(request.displayReason.zh, /元信息/)
  assert.match(request.displayReason.zh, /1 张卡片/)
  assert.equal(h.store.defs.some(def => def.id === 'demo-metric'), false)
  assert.equal(h.layout.load().cards.find(entry => entry.id === card.id).rows[0].cells.length, 2)
})

test('a rejected or unavailable delete approval leaves metadata and cards unchanged', async () => {
  const h = createAgentHarness({ approvalOutcome: 'rejected' })
  await seedMetadataAndCard(h)
  const beforeStore = JSON.stringify(h.store.toJSON())
  const beforeLayout = JSON.stringify(h.layout.load())
  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' }),
    error => error.code === 'approval-rejected',
  )
  assert.equal(JSON.stringify(h.store.toJSON()), beforeStore)
  assert.equal(JSON.stringify(h.layout.load()), beforeLayout)

  h.setApprovalOutcome('cancelled')
  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' }),
    error => error.code === 'approval-cancelled',
  )
  assert.equal(JSON.stringify(h.store.toJSON()), beforeStore)

  h.setApprovalAvailable(false)
  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' }),
    error => error.code === 'approval-unavailable',
  )
  assert.equal(JSON.stringify(h.store.toJSON()), beforeStore)
})

test('a target that disappears while approval is pending returns conflict without overwriting state', async () => {
  const h = createAgentHarness()
  await seedMetadataAndCard(h)
  h.setApprovalOutcome(async () => {
    h.store.remove('demo-metric')
    return 'allowed-once'
  })
  await assert.rejects(
    () => h.callTool('info_card_metadata', { action: 'delete', id: 'demo-metric' }),
    error => error.code === 'conflict',
  )
  assert.equal(h.store.defs.some(def => def.id === 'demo-metric'), false)
  assert.equal(h.layout.load().cards.length, 1, 'the card is left alone')
})

test('card and platform deletion also request approval, report impact and do not cascade', async () => {
  const h = createAgentHarness()
  const card = await seedMetadataAndCard(h)
  const removedCard = await h.callTool('info_card_card', { action: 'delete', id: card.id })
  assert.equal(removedCard.removed, card.id)
  assert.equal(h.approvalRequests.at(-1).toolName, 'info_card_card')
  assert.match(h.approvalRequests.at(-1).reason, /Users/)
  assert.match(h.approvalRequests.at(-1).reason, new RegExp(card.id))
  assert.ok(h.store.defs.some(def => def.id === 'demo-metric'))

  const removedPlatform = await h.callTool('info_card_platform', { action: 'delete', id: 'demo' })
  assert.equal(removedPlatform.removed, 'demo')
  assert.equal(removedPlatform.affectedCards, 0)
  assert.equal(removedPlatform.affected.includes('demo-metric'), true)
  const request = h.approvalRequests.at(-1)
  assert.equal(request.toolName, 'info_card_platform')
  assert.match(request.reason, /platform/i)
  assert.match(request.reason, /Demo/)
  assert.match(request.reason, /demo/)
  assert.match(request.reason, /1 metadata item\(s\)/)
  assert.match(request.displayReason.zh, /平台/)
  assert.equal(h.store.platforms.some(platform => platform.id === 'demo'), false)
  assert.ok(h.store.defs.some(def => def.id === 'demo-metric'), 'deleting a platform does not delete metadata')
  assert.ok(h.layout.load().cards.every(entry => entry.id !== card.id))
})
