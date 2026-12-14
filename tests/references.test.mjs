import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isReference,
  refsOf,
  refCountsOf,
  referenceValue,
  dependencyLevels,
  findReferenceCycle,
  resolveView,
} from '../src/host/core/references.ts'

function def(id, fields = {}) {
  return { id, label: id, preset: 'system', interface: 'clock', fields, format: { kind: 'text' }, display: { type: 'text' } }
}

test('isReference only accepts a single valid ref key', () => {
  assert.equal(isReference({ ref: 'sys-location' }), true)
  assert.equal(isReference({ ref: 'mine' }), true)
  assert.equal(isReference({ ref: '' }), false)
  assert.equal(isReference({ ref: 'Has Space' }), false)
  assert.equal(isReference({ ref: 'sys-location', extra: 1 }), false)
  assert.equal(isReference({ value: 'x' }), false)
  assert.equal(isReference('sys-location'), false)
  assert.equal(isReference(null), false)
  assert.equal(isReference(['sys-location']), false)
})

test('refsOf reports every reference field', () => {
  const refs = refsOf(def('weather', { city: { ref: 'sys-location' }, mode: 'auto' }))
  assert.deepEqual(refs, [{ field: 'city', id: 'sys-location' }])
  assert.deepEqual(refsOf(def('plain', { city: '北京' })), [])
})

test('refCountsOf counts direct references across definitions', () => {
  const counts = refCountsOf([
    def('a', { city: { ref: 'sys-location' } }),
    def('b', { city: { ref: 'sys-location' } }),
    def('c', { city: { ref: 'a' } }),
    def('d', { city: '北京' }),
  ])
  assert.deepEqual(counts, { 'sys-location': 2, a: 1 })
})

test('resolveView replaces references and keeps literals', () => {
  const view = resolveView([
    def('location', { city: 'Shanghai' }),
    def('weather', { city: { ref: 'location' }, mode: 'auto' }),
    def('plain', { city: '北京' }),
  ], id => (id === 'location' ? 'Shanghai' : undefined))
  assert.deepEqual(view.defs.map(entry => [entry.id, entry.fields]), [
    ['location', { city: 'Shanghai' }],
    ['weather', { city: 'Shanghai', mode: 'auto' }],
    ['plain', { city: '北京' }],
  ])
  assert.deepEqual(view.blocked, [])
})

test('resolveView blocks a missing donor and a missing value', () => {
  const view = resolveView([
    def('a', { city: { ref: 'deleted' } }),
    def('b', { city: { ref: 'quiet' } }),
    def('quiet', { value: 'x' }),
  ], () => undefined)
  assert.deepEqual(view.defs.map(entry => entry.id), ['quiet'])
  assert.deepEqual(view.blocked.map(entry => [entry.def.id, entry.missing, entry.reason]), [
    ['a', ['deleted'], 'missing-input'],
    ['b', ['quiet'], 'missing-input'],
  ])
})

test('resolveView resolves chains through lower levels', () => {
  const view = resolveView([
    def('c', { city: 'Shanghai' }),
    def('b', { city: { ref: 'c' } }),
    def('a', { city: { ref: 'b' } }),
  ], id => (id === 'c' ? 'Shanghai' : id === 'b' ? 'b-text' : undefined))
  const byId = new Map(view.defs.map(entry => [entry.id, entry]))
  assert.equal(byId.get('b').fields.city, 'Shanghai')
  assert.equal(byId.get('a').fields.city, 'b-text', 'the donor text, not the donor field, is borrowed')
  assert.deepEqual(view.blocked, [])
})

test('dependencyLevels orders chains and marks cycles', () => {
  const acyclic = dependencyLevels([
    def('c', { city: 'x' }),
    def('b', { city: { ref: 'c' } }),
    def('a', { city: { ref: 'b' } }),
  ])
  assert.equal(acyclic.levels.get('c'), 0)
  assert.equal(acyclic.levels.get('b'), 1)
  assert.equal(acyclic.levels.get('a'), 2)
  assert.equal(acyclic.cyclic.size, 0)

  const cyclic = dependencyLevels([def('a', { city: { ref: 'b' } }), def('b', { city: { ref: 'a' } })])
  assert.deepEqual([...cyclic.cyclic].sort(), ['a', 'b'])
})

test('a cycle blocks resolution instead of recursing forever', () => {
  const view = resolveView([
    def('a', { city: { ref: 'b' } }),
    def('b', { city: { ref: 'a' } }),
    def('self', { city: { ref: 'self' } }),
    def('into-cycle', { city: { ref: 'a' } }),
  ], () => 'Shanghai')
  assert.deepEqual(view.defs, [])
  const reasons = new Map(view.blocked.map(entry => [entry.def.id, entry.reason]))
  assert.equal(reasons.get('a'), 'reference-cycle')
  assert.equal(reasons.get('b'), 'reference-cycle')
  assert.equal(reasons.get('self'), 'reference-cycle')
  assert.equal(reasons.get('into-cycle'), 'missing-input', 'a consumer of a blocked definition is blocked too')
})

test('findReferenceCycle reports the field that closes the loop', () => {
  assert.deepEqual(findReferenceCycle([def('self', { city: { ref: 'self' } })], 'self'), {
    field: 'city', path: ['self', 'self'],
  })
  const cycle = findReferenceCycle([
    def('a', { city: { ref: 'b' } }),
    def('b', { city: { ref: 'a' } }),
  ], 'b')
  assert.equal(cycle.field, 'city')
  assert.deepEqual(cycle.path, ['b', 'a', 'b'])
  assert.equal(findReferenceCycle([def('a', { city: 'x' }), def('b', { city: { ref: 'a' } })], 'b'), undefined)
  assert.equal(findReferenceCycle([def('missing', { city: { ref: 'gone' } })], 'missing'), undefined)
})

test('referenceValue only lends a current non-link display text', () => {
  assert.equal(referenceValue({ status: 'ok', text: ' Shanghai ' }), 'Shanghai')
  assert.equal(referenceValue({ status: 'ok', text: '—' }), undefined)
  assert.equal(referenceValue({ status: 'ok', text: '' }), undefined)
  assert.equal(referenceValue({ status: 'ok', text: 'link', kind: 'link' }), undefined)
  assert.equal(referenceValue({ status: 'error', text: 'Shanghai' }), undefined)
  assert.equal(referenceValue({ status: 'unconfigured', text: '—' }), undefined)
  assert.equal(referenceValue({ status: 'loading', text: '—' }), undefined)
  assert.equal(referenceValue({ status: 'ok', stale: true, error: { code: 'x' }, text: 'Shanghai' }), 'Shanghai')
})
