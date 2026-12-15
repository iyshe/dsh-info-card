import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDef, validateLayout, validatePlatform } from '../src/host/core/validate.ts'

const platforms = [
  {
    id: 'demo',
    builtin: false,
    params: [
      { key: 'region', label: 'Region', type: 'text', value: 'cn' },
      { key: 'apiKey', label: 'Key', type: 'secret', ref: 'IC_DEMO' },
      { key: 'ip', label: 'IP', type: 'expression', expression: '$getIp()' },
    ],
  },
  {
    id: 'other',
    builtin: false,
    params: [
      { key: 'n', label: 'N', type: 'text', value: '3' },
      { key: 'count', label: 'Count', type: 'expression', expression: '1' },
    ],
  },
  { id: 'system', builtin: true, params: [{ key: 'hostname', label: 'Hostname', type: 'expression', expression: '$hostInfo(field: "hostname")' }] },
  { id: 'weather', builtin: true, params: [] },
]

const expression = {
  id: 'm1',
  label: '骰子',
  platform: 'demo',
  value: { kind: 'expression', expression: '$sum($randomInt(1,10), $randomInt(1,10))' },
  format: { kind: 'count' },
  display: { type: 'text' },
}

const request = {
  id: 'm2',
  label: '余额',
  platform: 'demo',
  value: { kind: 'request', method: 'GET', url: 'https://api.example.com/v1/credits?region={param:region}' },
  format: { kind: 'currency' },
  display: { type: 'text' },
  extract: { value: '$.data.balance' },
}

const check = (def, extra = {}) => validateDef(def, { platforms, ...extra })

test('valid expression and request definitions pass', () => {
  assert.equal(check(expression).ok, true, check(expression).error?.message)
  assert.equal(check(request).ok, true, check(request).error?.message)
})

test('refresh interval is optional and bounded', () => {
  assert.equal(check({ ...expression, refresh: { intervalSec: 30 } }).ok, true)
  assert.equal(check({ ...expression, refresh: { intervalSec: 86_400 } }).ok, true)
  assert.equal(check({ ...expression, refresh: { intervalSec: 29 } }).error.code, 'invalid-refresh')
  assert.equal(check({ ...expression, refresh: 60 }).error.code, 'invalid-refresh')
})

test('identifier, label, platform and reserved id rules reject bad input', () => {
  assert.equal(check({ ...expression, id: 'Bad Id' }).error.code, 'invalid-id')
  assert.equal(check({ ...expression, id: 'sys-x' }).error.code, 'reserved-id')
  assert.equal(check({ ...expression, id: 'dsh-x' }).error.code, 'reserved-id')
  assert.equal(check({ ...expression, id: 'weather-x' }).ok, true)
  assert.equal(check({ ...expression, id: 'ark-custom' }).ok, true)
  assert.equal(check({ ...expression, label: '' }).error.code, 'invalid-label')
  assert.equal(check({ ...expression, platform: 'nope' }).error.code, 'unknown-platform')
  assert.equal(check(expression, { existing: [{ id: 'm1' }] }).error.code, 'duplicate-id')
})

test('legacy value shapes are refused', () => {
  assert.equal(check({ ...expression, value: { kind: 'param', param: 'region' } }).error.code, 'invalid-value')
  assert.equal(check({ ...expression, value: { kind: 'env', name: 'X' } }).error.code, 'invalid-value')
  assert.equal(check({ ...expression, value: { kind: 'function', fn: 'getIp' } }).error.code, 'invalid-value')
  assert.equal(check({ ...expression, value: undefined }).error.code, 'invalid-value')
  assert.equal(check({ ...expression, fields: {} }).error.code, 'invalid-fields')
  assert.equal(check({ ...expression, interface: 'clock' }).error.code, 'invalid-interface')
})

test('expression validation checks functions, variables and argument shapes', () => {
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$nope()' } }).error.code, 'unknown-function')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$demo.missing' } }).error.code, 'unknown-param')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$gone.value' } }).error.code, 'unknown-platform')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$formatTime()' } }).error.code, 'missing-arg')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$sum("x", 1)' } }).error.code, 'invalid-arg-type')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$md5(' } }).error.code, 'invalid-expression')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '' } }).error.code, 'invalid-expression')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$arkUsage(window: "session").missing' } }).error.code, 'unknown-field')
})

test('expression results must fit the declared format', () => {
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$weather(city: "上海", metric: "humidity")' }, format: { kind: 'text' }, display: { type: 'text' } }).ok, true)
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$sum(1, 2)' }, format: { kind: 'percent' }, display: { type: 'text' } }).error.code, 'incompatible-value')
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$arkUsage(window: "session")' }, format: { kind: 'percent' }, display: { type: 'bar' } }).ok, true)
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$dshBalance()' }, format: { kind: 'currency' }, display: { type: 'text' } }).ok, true)
  assert.equal(check({ ...expression, value: { kind: 'expression', expression: '$md5("x")' }, format: { kind: 'text' }, display: { type: 'text' } }).ok, true)
})

test('expression items carry no extraction paths and no signer', () => {
  assert.equal(check({ ...expression, extract: { value: '$' } }).error.code, 'invalid-extract')
  assert.equal(check({ ...expression, sign: { scheme: 'hmac-auth' } }).error.code, 'invalid-sign')
})

test('request definitions need an absolute https URL, a value path and valid signer roles', () => {
  assert.equal(check({ ...request, value: { kind: 'request', method: 'PUT', url: 'https://x.test' } }).error.code, 'invalid-request')
  assert.equal(check({ ...request, value: { kind: 'request', method: 'GET', url: '/v1' } }).error.code, 'invalid-request')
  assert.equal(check({ ...request, value: { kind: 'request', method: 'GET', url: 'http://x.test' } }).error.code, 'invalid-request')
  assert.equal(check({ ...request, extract: undefined }).error.code, 'invalid-extract')
  assert.equal(check({ ...request, sign: { scheme: 'nope' } }).error.code, 'invalid-sign')
  assert.equal(check({ ...request, sign: { scheme: 'hmac-auth', credentials: { sk: 'region' } } }).ok, true)
  assert.equal(check({ ...request, sign: { scheme: 'hmac-auth', credentials: { sk: 'missing' } } }).error.code, 'invalid-sign')
})

test('link definitions carry no value and need a valid url', () => {
  const link = { id: 'l1', label: '用量', platform: 'demo', format: { kind: 'link' }, display: { type: 'link' }, link: { url: 'https://example.com/usage' } }
  assert.equal(check(link).ok, true)
  assert.equal(check({ ...link, value: { kind: 'expression', expression: '$sum(1,2)' } }).error.code, 'invalid-value')
  assert.equal(check({ ...link, link: { url: 'http://x.test' } }).error.code, 'invalid-link')
})

test('platform descriptors only carry a namespace and parameters', () => {
  const platform = { id: 'mine', label: 'Mine', params: [] }
  assert.equal(validatePlatform(platform, { existing: [], builtin: ['system'], platforms }).ok, true)
  for (const key of ['baseUrl', 'auth', 'headers', 'kind', 'adapter', 'interfaces']) {
    assert.equal(validatePlatform({ ...platform, [key]: {} }, { existing: [], builtin: ['system'], platforms }).error.code, 'invalid-platform')
  }
  assert.equal(validatePlatform({ ...platform, id: 'system' }, { existing: [], builtin: ['system'], platforms }).error.code, 'reserved-id')
  assert.equal(validatePlatform({ ...platform, id: 'env' }, { existing: [], builtin: ['system'], platforms }).error.code, 'reserved-id')
})

test('platform parameters validate their type-specific fields', () => {
  const param = value => validatePlatform({ id: 'p', label: 'P', params: [value] }, { platforms })
  assert.equal(param({ key: 'region', label: 'Region', type: 'text', value: 'cn' }).ok, true)
  assert.equal(param({ key: 'region', label: 'Region', type: 'boolean', value: 'cn' }).error.code, 'invalid-params')
  assert.equal(param({ key: 'region', label: 'Region', type: 'select', options: ['a'], value: 'b' }).error.code, 'invalid-params')
  assert.equal(param({ key: 'key', label: 'Key', type: 'secret', ref: 'IC_X' }).ok, true)
  assert.equal(param({ key: 'host', label: 'Host', type: 'env', env: 'API_HOST' }).ok, true)
  assert.equal(param({ key: 'calc', label: 'Calc', type: 'expression', expression: '$md5($demo.region)' }).ok, true)
  assert.equal(param({ key: 'calc', label: 'Calc', type: 'expression', expression: '$md5(' }).error.code, 'invalid-expression')
  assert.equal(param({ key: 'calc', label: 'Calc', type: 'function', fn: 'getIp' }).error.code, 'invalid-params')
})

test('cross-platform parameter references work and cycles are rejected', () => {
  const good = validatePlatform({
    id: 'p',
    label: 'P',
    params: [{ key: 'x', label: 'X', type: 'expression', expression: '$other.n' }],
  }, { platforms })
  assert.equal(good.ok, true, good.error?.message)
  const cycle = validatePlatform({
    id: 'p',
    label: 'P',
    params: [{ key: 'x', label: 'X', type: 'expression', expression: '$p.y' }, { key: 'y', label: 'Y', type: 'expression', expression: '$p.x' }],
  }, { platforms })
  assert.equal(cycle.ok, false)
  assert.equal(cycle.error.code, 'param-cycle')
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
