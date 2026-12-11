import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDef, validateLayout } from '../src/host/core/validate.ts'

const presets = [
  { id: 'custom', interfaces: [{ id: 'http' }] },
  { id: 'deepseek', interfaces: [{ id: 'account-balance' }] },
  { id: 'volcengine', interfaces: [{ id: 'coding-plan-quota' }] },
]

const base = {
  id: 'm1',
  label: '余额',
  preset: 'custom',
  format: { kind: 'currency' },
  display: { type: 'text' },
  extract: { value: '$.data.balance' },
  request: { url: 'https://example.com/api', method: 'GET', auth: { type: 'none' } },
}

test('a valid definition passes', () => {
  assert.equal(validateDef(base, { presets }).ok, true)
})

test('identifier and label rules reject bad input', () => {
  assert.equal(validateDef({ ...base, id: 'Bad Id' }, { presets }).error.code, 'invalid-id')
  assert.equal(validateDef({ ...base, label: '' }, { presets }).error.code, 'invalid-label')
  assert.equal(validateDef({ ...base, label: 'x'.repeat(41) }, { presets }).error.code, 'invalid-label')
  assert.equal(validateDef(base, { presets, existing: [{ id: 'm1' }] }).error.code, 'duplicate-id')
})

test('unknown preset or interface is refused', () => {
  assert.equal(validateDef({ ...base, preset: 'nope' }, { presets }).error.code, 'unknown-preset')
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: 'nope' }, { presets }).error.code, 'unknown-interface')
})

test('display compatibility matrix is enforced', () => {
  assert.equal(validateDef({ ...base, display: { type: 'bar' } }, { presets }).error.code, 'incompatible-display')
  assert.equal(validateDef({ ...base, format: { kind: 'percent' }, display: { type: 'switch' }, extract: { value: '$.a', limit: '$.b', derive: 'ratio' } }, { presets }).error.code, 'incompatible-display')
  const ok = validateDef({ ...base, format: { kind: 'percent' }, display: { type: 'bar' }, extract: { value: '$.a', limit: '$.b', derive: 'ratio' } }, { presets })
  assert.equal(ok.ok, true)
})

test('display options are range checked', () => {
  const bad = { ...base, display: { type: 'text', options: { decimals: 9 } } }
  assert.equal(validateDef(bad, { presets }).error.code, 'invalid-display')
  const badHeight = { ...base, format: { kind: 'percent' }, display: { type: 'bar', options: { height: 40 } }, extract: { value: '$.a', limit: '$.b', derive: 'ratio' } }
  assert.equal(validateDef(badHeight, { presets }).error.code, 'invalid-display')
  const badThresholds = { ...base, format: { kind: 'percent' }, display: { type: 'badge', options: { thresholds: [90, 80] } }, extract: { value: '$.a', limit: '$.b', derive: 'ratio' } }
  assert.equal(validateDef(badThresholds, { presets }).error.code, 'invalid-display')
})

test('extraction paths are bounded and parsed', () => {
  assert.equal(validateDef({ ...base, extract: { value: '$.a[' } }, { presets }).error.code, 'invalid-path')
  assert.equal(validateDef({ ...base, extract: {} }, { presets }).error.code, 'invalid-extract')
  assert.equal(validateDef({ ...base, format: { kind: 'percent' }, display: { type: 'bar' }, extract: { value: '$.a', derive: 'ratio' } }, { presets }).error.code, 'invalid-extract')
})

test('custom requests enforce URL and auth shape', () => {
  assert.equal(validateDef({ ...base, request: { ...base.request, url: 'http://example.com/a' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { ...base.request, url: 'https://user:pass@example.com/a' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { ...base.request, url: 'https://example.com/a#x' } }, { presets }).error.code, 'invalid-request')
  const bearer = { ...base, request: { ...base.request, auth: { type: 'bearer', ref: 'MY_KEY' } } }
  assert.equal(validateDef(bearer, { presets }).ok, true)
  const badRef = { ...base, request: { ...base.request, auth: { type: 'bearer', ref: '1bad' } } }
  assert.equal(validateDef(badRef, { presets }).error.code, 'invalid-request')
})

test('definition count is capped on create', () => {
  const existing = Array.from({ length: 32 }, (_, index) => ({ id: `x${index}` }))
  assert.equal(validateDef(base, { presets, existing }).error.code, 'too-many-definitions')
})

const layout = {
  version: 1,
  revision: 1,
  zones: { 'top-right': { offsetX: 16, offsetY: 16 } },
  cards: [{ id: 'c1', zone: 'top-right', metrics: ['m1'], layout: 'rows' }],
}

test('valid layout passes and bad cards are refused', () => {
  assert.equal(validateLayout(layout).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...layout.cards[0], metrics: [] }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...layout.cards[0], metrics: ['a', 'b', 'c', 'd', 'e'] }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...layout.cards[0], zone: 'middle' }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...layout.cards[0], id: 'c1' }, { ...layout.cards[0], id: 'c1' }] }).error.code, 'invalid-layout')
})

test('card anchors accept floating corners and known slots', () => {
  const card = layout.cards[0]
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'floating', zone: 'bottom-left' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'slot', slot: 'shell.bottom', order: 2, fallback: 'float' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'free', x: 120, y: 64 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'free', x: '120' } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'slot', slot: 'shell.top' } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'nope' } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, anchor: { kind: 'floating', zone: 'composer-dock' } }] }).error.code, 'invalid-layout')
})

test('card width, alignment and colors validate', () => {
  const card = layout.cards[0]
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, width: { unit: 'auto' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, width: { unit: '%', value: 100 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, width: { unit: 'px', value: 240 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, width: { unit: '%', value: 120 } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, width: { unit: 'em', value: 2 } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, align: { horizontal: 'center', vertical: 'center' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, align: { horizontal: 'middle' } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, colors: { background: '#112233', text: '#ffffff' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, colors: { background: 'red' } }] }).error.code, 'invalid-layout')
})

test('card height is optional and bounded', () => {
  const card = layout.cards[0]
  assert.equal(validateLayout(layout).ok, true, 'cards without a height still load')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'auto' } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: 96 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: 40 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: 800 } }] }).ok, true)
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: 5 } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: 2000 } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: '%', value: 50 } }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...layout, cards: [{ ...card, height: { unit: 'px', value: '96' } }] }).error.code, 'invalid-layout')
})