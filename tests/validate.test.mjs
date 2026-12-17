import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDef, validateLayout, validatePlatform, validatePlatformScripts, validateScripts } from '../src/host/core/validate.ts'

const platforms = [
  { id: 'demo', builtin: false, label: 'Demo', params: [] },
  { id: 'other', builtin: false, label: 'Other', params: [] },
  { id: 'system', builtin: true, label: 'System', params: [] },
]

const script = 'async function (ctx) { return "ok" }'

const validDef = {
  id: 'm1',
  label: 'Metric',
  platform: 'demo',
  display: { type: 'text' },
  script,
}

const validPlatform = (param) => ({ id: 'p', label: 'P', params: [param] })

test('valid script definitions pass structural validation', () => {
  const checked = validateDef(validDef, { platforms, existing: [] })
  assert.equal(checked.ok, true, checked.error?.message)
  const withColor = validateDef({ ...validDef, colorScript: 'async function (value, ctx) { return "success" }' }, { platforms })
  assert.equal(withColor.ok, true)
  for (const type of ['text', 'badge', 'bar', 'gauge', 'switch']) {
    assert.equal(validateDef({ ...validDef, display: { type } }, { platforms }).ok, true)
  }
})

test('gauge size accepts the four Arco sizes and only applies to gauge', () => {
  for (const size of ['mini', 'small', 'default', 'large']) {
    assert.equal(validateDef({ ...validDef, display: { type: 'gauge', size } }, { platforms }).ok, true, size)
  }
  assert.equal(validateDef({ ...validDef, display: { type: 'gauge' } }, { platforms }).ok, true, 'gauge size is optional and defaults to small')
  const bad = validateDef({ ...validDef, display: { type: 'gauge', size: 'huge' } }, { platforms })
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-display')
  assert.equal(bad.error.field, 'display.size')
  const wrongType = validateDef({ ...validDef, display: { type: 'bar', size: 'large' } }, { platforms })
  assert.equal(wrongType.ok, false)
  assert.equal(wrongType.error.code, 'invalid-display')
  assert.equal(wrongType.error.field, 'display.size')
  assert.equal(validateDef({ ...validDef, display: { type: 'gauge-mini' } }, { platforms }).ok, false, 'gauge-mini is not a display form')
})

test('refresh is optional and bounded', () => {
  assert.equal(validateDef(validDef, { platforms }).ok, true)
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 5 } }, { platforms }).ok, true)
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 29 } }, { platforms }).ok, true)
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 30 } }, { platforms }).ok, true)
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 4 } }, { platforms }).error.code, 'invalid-refresh')
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 4 } }, { platforms }).error.message, 'intervalSec must be an integer within 5..86400')
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 86401 } }, { platforms }).error.code, 'invalid-refresh')
  assert.equal(validateDef({ ...validDef, refresh: { intervalSec: 60.5 } }, { platforms }).error.code, 'invalid-refresh')
})

test('identifier, label, platform and reserved id rules reject bad input', () => {
  assert.equal(validateDef({ ...validDef, id: 'Bad' }, { platforms }).error.code, 'invalid-id')
  assert.equal(validateDef({ ...validDef, label: ' ' }, { platforms }).error.code, 'invalid-label')
  assert.equal(validateDef({ ...validDef, platform: 'gone' }, { platforms }).error.code, 'unknown-platform')
  assert.equal(validateDef({ ...validDef, id: 'sys-clock' }, { platforms }).error.code, 'reserved-id')
  assert.equal(validateDef({ ...validDef, id: 'dsh-version' }, { platforms }).error.code, 'reserved-id')
  assert.equal(validateDef(validDef, { platforms, existing: [{ id: 'm1' }] }).error.code, 'duplicate-id')
})

test('legacy value, request, format and link fields are refused', () => {
  for (const [field, code, value] of [
    ['value', 'invalid-value', { kind: 'expression', expression: '$now()' }],
    ['format', 'invalid-format', { kind: 'text' }],
    ['extract', 'invalid-extract', { value: '$.x' }],
    ['sign', 'invalid-sign', { scheme: 'basic' }],
    ['link', 'invalid-link', { url: 'https://example.test/' }],
  ]) {
    const checked = validateDef({ ...validDef, [field]: value }, { platforms })
    assert.equal(checked.ok, false)
    assert.equal(checked.error.code, code)
  }
  assert.equal(validateDef({ ...validDef, display: { type: 'text', options: { decimals: 2 } } }, { platforms }).error.code, 'invalid-display')
  assert.equal(validateDef({ ...validDef, display: { type: 'link' } }, { platforms }).error.code, 'invalid-display')
})

test('live metadata is built in and cannot be saved by users', () => {
  const checked = validateDef({ ...validDef, live: 'time', script: undefined }, { platforms })
  assert.equal(checked.ok, false)
  assert.equal(checked.error.code, 'invalid-display')
})

test('a value script is required and a color script is optional text', () => {
  assert.equal(validateDef({ ...validDef, script: '' }, { platforms }).error.code, 'invalid-script')
  assert.equal(validateDef({ ...validDef, script: 42 }, { platforms }).error.code, 'invalid-script')
  assert.equal(validateDef({ ...validDef, script: 'x'.repeat(20 * 1024) }, { platforms }).error.code, 'invalid-script')
  assert.equal(validateDef({ ...validDef, colorScript: '' }, { platforms }).error.code, 'invalid-script')
  assert.equal(validateDef({ ...validDef, colorScript: 42 }, { platforms }).error.code, 'invalid-script')
})

test('platform parameters validate their new type-specific fields and reject expressions', () => {
  const check = value => validatePlatform(validPlatform(value), { platforms })
  assert.equal(check({ key: 'region', label: 'Region', type: 'text', value: 'cn' }).ok, true)
  assert.equal(check({ key: 'on', label: 'On', type: 'boolean', value: 'yes' }).error.code, 'invalid-params')
  assert.equal(check({ key: 'region', label: 'Region', type: 'select', options: ['a'], value: 'b' }).error.code, 'invalid-params')
  assert.equal(check({ key: 'key', label: 'Key', type: 'secret', ref: 'IC_X' }).ok, true)
  assert.equal(check({ key: 'host', label: 'Host', type: 'env', env: 'API_HOST' }).ok, true)
  assert.equal(check({ key: 'calc', label: 'Calc', type: 'script', script }).ok, true)
  const expression = check({ key: 'calc', label: 'Calc', type: 'expression', expression: '$md5($demo.region)' })
  assert.equal(expression.ok, false)
  assert.match(expression.error.message, /expression/)
  assert.equal(check({ key: 'calc', label: 'Calc', type: 'function', fn: 'getIp' }).error.code, 'invalid-params')
  assert.equal(check({ key: 'calc', label: 'Calc', type: 'script' }).error.code, 'invalid-script')
})

test('platform scripts are compiled asynchronously without executing their bodies', async () => {
  assert.deepEqual(await validatePlatformScripts(validPlatform({ key: 'calc', label: 'Calc', type: 'script', script })), { ok: true })
  const bad = await validatePlatformScripts(validPlatform({ key: 'calc', label: 'Calc', type: 'script', script: 'async function (ctx) {' }))
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-script')
  assert.match(bad.error.field, /calc\.script/)
  assert.deepEqual(await validateScripts(validDef), { ok: true })
  const badColor = await validateScripts({ ...validDef, colorScript: 'not a function' })
  assert.equal(badColor.ok, false)
  assert.equal(badColor.error.field, 'colorScript')
  const badScript = await validateScripts({ ...validDef, script: '1 + 1' })
  assert.equal(badScript.ok, false)
  assert.equal(badScript.error.field, 'script')
})

test('the layout validator still accepts a rows card', () => {
  const checked = validateLayout({
    version: 2,
    revision: 1,
    zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'm1' }] }] }],
  })
  assert.equal(checked.ok, true)
})

test('the layout validator accepts single-edge anchors with their free-axis coordinate', () => {
  const card = anchor => ({
    id: 'c1',
    zone: 'top-right',
    rows: [{ cells: [{ metric: 'm1' }] }],
    anchor,
  })
  const check = anchor => validateLayout({ version: 2, revision: 1, zones: {}, cards: [card(anchor)] })
  assert.equal(check({ kind: 'edge', edge: 'left', y: 120 }).ok, true)
  assert.equal(check({ kind: 'edge', edge: 'right', y: 120 }).ok, true)
  assert.equal(check({ kind: 'edge', edge: 'top', x: 80 }).ok, true)
  assert.equal(check({ kind: 'edge', edge: 'bottom', x: 80 }).ok, true)
  assert.equal(check({ kind: 'edge', edge: 'right' }).ok, false, 'a horizontal edge needs y')
  assert.equal(check({ kind: 'edge', edge: 'bottom' }).ok, false, 'a vertical edge needs x')
  assert.equal(check({ kind: 'edge', edge: 'center', y: 120 }).ok, false, 'the edge must be left, right, top or bottom')
  assert.equal(check({ kind: 'edge', edge: 'top', x: '80' }).ok, false, 'the free-axis coordinate must be numeric')
})

test('cell display labels are optional strings of at most 40 characters', () => {
  const card = label => ({
    id: 'c1',
    zone: 'top-right',
    rows: [{ cells: [{ metric: 'm1', label }] }],
  })
  const check = label => validateLayout({ version: 2, revision: 1, zones: {}, cards: [card(label)] })
  assert.equal(check(undefined).ok, true)
  assert.equal(check('温度').ok, true)
  assert.equal(check('   ').ok, true)
  assert.equal(check('').ok, true)
  assert.equal(check('x'.repeat(40)).ok, true)
  assert.equal(check(42).ok, false)
  assert.equal(check('x'.repeat(41)).ok, false)
})

test('cards accept an optional boolean bare field', () => {
  const card = bare => ({
    id: 'c1',
    zone: 'top-right',
    rows: [{ cells: [{ metric: 'm1' }] }],
    ...(bare === undefined ? {} : { bare }),
  })
  const check = bare => validateLayout({ version: 2, revision: 1, zones: {}, cards: [card(bare)] })
  assert.equal(check(undefined).ok, true)
  assert.equal(check(false).ok, true)
  assert.equal(check(true).ok, true)
  assert.equal(check('yes').ok, false)
  assert.equal(check(1).ok, false)
  assert.equal(check({}).ok, false)
})

test('cards accept an optional boolean compact field independently of bare', () => {
  const card = compact => ({
    id: 'c1',
    zone: 'top-right',
    rows: [{ cells: [{ metric: 'm1' }] }],
    bare: true,
    ...(compact === undefined ? {} : { compact }),
  })
  const check = compact => validateLayout({ version: 2, revision: 1, zones: {}, cards: [card(compact)] })
  assert.equal(check(undefined).ok, true)
  assert.equal(check(false).ok, true)
  assert.equal(check(true).ok, true)
  assert.equal(check('yes').ok, false)
  assert.equal(check(1).ok, false)
  assert.equal(check({}).ok, false)
})
