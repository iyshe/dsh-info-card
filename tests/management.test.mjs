import test from 'node:test'
import assert from 'node:assert/strict'
import { createAgentHarness, demoPlatform, demoDef } from './agent-harness.mjs'
import { observedDependencyMap, clearObservedDependencies } from '../src/host/core/script-context.ts'

async function defineDemo(h) {
  const platform = await h.management.platformDefine({ platform: demoPlatform })
  assert.equal(platform.platform.id, 'demo')
  const def = await h.management.defineMetadata({ def: demoDef })
  assert.equal(def.def.id, 'demo-metric')
}

test('management reads and probes match the panel channel for the same payload', async () => {
  const h = createAgentHarness()
  await defineDemo(h)

  const directDefinitions = await h.management.definitions('en')
  const viaChannel = await h.handler('definitions', { locale: 'en' }, undefined)
  assert.equal(viaChannel.ok, true)
  assert.deepEqual(viaChannel.value, directDefinitions)
  assert.equal(typeof directDefinitions.catalogRevision, 'number')

  const directTest = await h.management.testMetadata({ def: demoDef })
  const channelTest = await h.handler('test', { def: demoDef, locale: 'en' }, undefined)
  assert.equal(channelTest.ok, true)
  assert.deepEqual(channelTest.value, directTest)
  assert.equal(directTest.status, 'ok')
  assert.equal(directTest.values[0].value, 'cn')
})

test('user platform updates preserve preset provenance and built-ins stay protected', async () => {
  const h = createAgentHarness()
  h.store.definePlatform({ id: 'preset-demo', label: 'Preset', params: [], preset: 'wttr' })

  const updated = await h.management.platformUpdate({
    id: 'preset-demo',
    platform: { id: 'preset-demo', label: 'Edited', params: [], preset: 'forged' },
  })
  assert.equal(updated.platform.label, 'Edited')
  assert.equal(updated.platform.preset, 'wttr')
  assert.equal(h.store.platforms.find(platform => platform.id === 'preset-demo').preset, 'wttr')

  await assert.rejects(
    () => h.management.platformUpdate({ id: 'system', platform: { id: 'system', label: 'X', params: [] } }),
    error => error.code === 'builtin-platform',
  )
  await assert.rejects(
    () => h.management.deletePlatform({ id: 'system' }),
    error => error.code === 'builtin-platform',
  )
  await assert.rejects(
    () => h.management.deleteMetadata({ id: 'sys-clock' }),
    error => error.code === 'builtin-readonly',
  )

  const colored = await h.management.updateMetadata({
    id: 'sys-ip',
    def: { id: 'sys-ip', colorScript: 'async function (value, ctx) { return "success" }' },
  })
  assert.equal(colored.def.colorScript, 'async function (value, ctx) { return "success" }')
  assert.equal(h.store.builtinColors['sys-ip'], colored.def.colorScript)
})

test('an invalid metadata save leaves all stores untouched', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  const beforeDefs = JSON.stringify(h.store.defs)
  const beforeLayout = JSON.stringify(h.layout.load())

  await assert.rejects(
    () => h.management.defineMetadata({
      def: { ...demoDef, id: 'broken', script: 'async function (ctx) { return ( }' },
    }),
    error => error.code === 'invalid-script' && error.field === 'script',
  )
  await assert.rejects(
    () => h.management.defineMetadata({ def: { ...demoDef, id: 'ghost', platform: 'missing' } }),
    error => error.code === 'unknown-platform',
  )

  assert.equal(JSON.stringify(h.store.defs), beforeDefs)
  assert.equal(JSON.stringify(h.layout.load()), beforeLayout)
})

test('updating metadata clears observed dependencies and uses the new runtime signature', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  clearObservedDependencies()
  observedDependencyMap().set('def:demo-metric', new Map([['demo', new Set(['region'])]]))
  assert.equal(observedDependencyMap().has('def:demo-metric'), true)
  try {
    const updated = await h.management.updateMetadata({
      id: 'demo-metric',
      def: { ...demoDef, label: 'Updated metric', script: 'async function (ctx) { return "new" }' },
    })
    assert.equal(updated.def.label, 'Updated metric')
    assert.equal(observedDependencyMap().has('def:demo-metric'), false)
    const tested = await h.management.testMetadata({ def: updated.def })
    assert.equal(tested.values[0].value, 'new')
  } finally {
    clearObservedDependencies()
  }
})

test('deletion impact counts own metadata, cross-platform references and card cells', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  await h.management.platformDefine({
    platform: {
      id: 'other', label: 'Other',
      params: [{
        key: 'mirror', label: 'Mirror', type: 'script',
        script: 'async function (ctx) { return String(await ctx.platforms.demo.params.region) }',
      }],
    },
  })
  await h.management.defineMetadata({
    def: {
      id: 'cross', label: 'Cross', platform: 'other',
      display: { type: 'text' },
      script: 'async function (ctx) { return String(await ctx.platforms.demo.params.region) }',
    },
  })
  const cardA = await h.management.createCard({
    card: { label: 'A', rows: [{ cells: [{ metric: 'demo-metric' }] }, { cells: [{ metric: 'cross' }] }] },
  })
  const cardB = await h.management.createCard({
    card: { label: 'B', rows: [{ cells: [{ metric: 'cross' }, { metric: 'demo-metric' }] }, { cells: [{ metric: 'cross' }] }] },
  })

  const impact = h.management.platformImpact('demo')
  assert.deepEqual(impact.affected, ['demo-metric'])
  assert.equal(impact.affectedParams, 1)
  assert.equal(impact.affectedItems, 1)
  assert.equal(impact.cardCount, 2)
  assert.equal(impact.cellCount, 5)
  assert.deepEqual(impact.cards.map(card => card.id).sort(), [cardA.card.id, cardB.card.id].sort())

  const removed = await h.handler('platform/delete', { id: 'demo' }, undefined)
  assert.equal(removed.ok, true)
  assert.deepEqual(removed.value.affected, impact.affected)
  assert.equal(removed.value.affectedParams, impact.affectedParams)
  assert.equal(removed.value.affectedItems, impact.affectedItems)
  assert.equal(removed.value.affectedCards, impact.cardCount)
  assert.equal(removed.value.affectedCells, impact.cellCount)
  assert.deepEqual(removed.value.cards, impact.cards)

  assert.ok(h.store.defs.some(def => def.id === 'demo-metric'), 'deleting a platform does not cascade its metadata')
  const layout = h.layout.load()
  assert.ok(layout.cards.some(card => card.id === cardA.card.id && card.rows[0].cells[0].metric === 'demo-metric'))
})

test('metadata deletion impact names the referencing cards and never removes their cells', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  const card = await h.management.createCard({
    card: { label: 'Users', rows: [{ cells: [{ metric: 'demo-metric' }, { metric: 'demo-metric' }] }] },
  })
  const impact = h.management.metadataImpact('demo-metric')
  assert.equal(impact.cardCount, 1)
  assert.equal(impact.cellCount, 2)
  assert.deepEqual(impact.cards, [{ id: card.card.id, label: 'Users', cells: 2 }])

  const removed = await h.management.deleteMetadata({ id: 'demo-metric' })
  assert.equal(removed.removed, 'demo-metric')
  assert.equal(removed.affectedCards, 1)
  assert.equal(removed.affectedCells, 2)
  assert.equal(h.store.defs.some(def => def.id === 'demo-metric'), false)
  assert.equal(h.layout.load().cards.find(entry => entry.id === card.card.id).rows[0].cells[0].metric, 'demo-metric')
  await assert.rejects(() => h.management.deleteMetadata({ id: 'demo-metric' }), error => error.code === 'missing-id')
})

test('card operations default placement and size, reject unknown references, and delete only the target', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  const initialRevision = h.layout.load().revision

  const first = await h.management.createCard({
    card: { label: '  Hello  ', rows: [{ cells: [{ metric: 'demo-metric', label: 'Reading' }] }] },
  })
  assert.match(first.card.id, /^c[0-9a-f]+$/)
  assert.equal(first.card.label, 'Hello')
  assert.deepEqual(first.card.width, { unit: 'auto', value: 240 })
  assert.deepEqual(first.card.height, { unit: 'auto', value: 96 })
  assert.deepEqual(first.card.anchor, { kind: 'floating', zone: 'top-right' })
  assert.equal(first.card.zone, 'top-right')
  assert.equal(first.revision, initialRevision + 1)

  const second = await h.management.createCard({
    card: { id: 'second-card', label: 'Second', rows: [{ cells: [{ metric: 'demo-metric' }] }] },
  })
  assert.equal(second.card.id, 'second-card')

  await assert.rejects(
    () => h.management.createCard({ card: { id: 'second-card', label: 'Duplicate', rows: [{ cells: [{ metric: 'demo-metric' }] }] } }),
    error => error.code === 'duplicate-id',
  )
  const beforeUnknown = JSON.stringify(h.layout.load())
  await assert.rejects(
    () => h.management.createCard({ card: { label: 'Bad', rows: [{ cells: [{ metric: 'missing' }] }] } }),
    error => error.code === 'unknown-metadata' && /missing/.test(error.message),
  )
  assert.equal(JSON.stringify(h.layout.load()), beforeUnknown)

  const updated = await h.management.updateCard({
    id: first.card.id,
    card: { ...first.card, label: 'Updated', rows: [{ cells: [{ metric: 'demo-metric' }] }] },
  })
  assert.equal(updated.card.label, 'Updated')
  assert.equal(h.layout.load().cards.find(entry => entry.id === second.card.id).label, 'Second')

  const beforeUpdateRef = JSON.stringify(h.layout.load())
  await assert.rejects(
    () => h.management.updateCard({
      id: first.card.id,
      card: { ...first.card, rows: [{ cells: [{ metric: 'missing' }] }] },
    }),
    error => error.code === 'unknown-metadata',
  )
  assert.equal(JSON.stringify(h.layout.load()), beforeUpdateRef)

  const removed = await h.management.deleteCard({ id: second.card.id })
  assert.equal(removed.removed, 'second-card')
  assert.ok(h.layout.load().cards.some(card => card.id === first.card.id))
  assert.ok(h.store.defs.some(def => def.id === 'demo-metric'))
})

test('concurrent card creates are serialized and a stale panel layout cannot overwrite them', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  const before = await h.handler('layout', {}, undefined)
  const beforeRevision = before.value.revision

  const [first, second] = await Promise.all([
    h.management.createCard({ card: { label: 'One', rows: [{ cells: [{ metric: 'demo-metric' }] }] } }),
    h.management.createCard({ card: { label: 'Two', rows: [{ cells: [{ metric: 'demo-metric' }] }] } }),
  ])
  assert.notEqual(first.card.id, second.card.id)
  assert.equal(h.layout.load().revision, beforeRevision + 2)
  assert.deepEqual(h.layout.load().cards.map(card => card.id).sort(), [first.card.id, second.card.id].sort())

  const staleLayout = {
    ...before.value.layout,
    cards: [...before.value.layout.cards, {
      id: 'stale-card', zone: 'top-right', rows: [{ cells: [{ metric: 'demo-metric' }] }],
    }],
  }
  const saved = await h.handler('layout/save', { revision: beforeRevision, layout: staleLayout }, undefined)
  assert.equal(saved.ok, true)
  assert.equal(saved.value.conflict, true)
  const finalCards = h.layout.load().cards.map(card => card.id)
  assert.ok(finalCards.includes(first.card.id))
  assert.ok(finalCards.includes(second.card.id))
  assert.equal(finalCards.includes('stale-card'), false)
})

test('catalog detail returns editable definitions without losing metadata scripts', async () => {
  const h = createAgentHarness()
  await defineDemo(h)
  const platform = h.management.catalogDetail('platform', 'demo')
  assert.equal(platform.item.id, 'demo')
  assert.equal(platform.item.params[0].key, 'region')
  const metadata = h.management.catalogDetail('metadata', 'demo-metric')
  assert.equal(metadata.item.script, demoDef.script)
  assert.equal(metadata.item.display.type, 'text')
  const summary = h.management.catalog('en')
  assert.ok(summary.metadata.some(def => def.id === 'demo-metric' && def.editable === true))
  assert.ok(summary.platforms.some(platform => platform.id === 'system' && platform.builtin === true && platform.editable === false))
})
