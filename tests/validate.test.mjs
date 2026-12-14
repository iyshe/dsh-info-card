import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDef, validateLayout, validatePlatform } from '../src/host/core/validate.ts'
import { volcengineArkPlatformType } from '../src/host/presets/volcengine-ark.ts'

const presets = [
  { id: 'openrouter', builtin: false, interfaces: [] },
  { id: 'ark', builtin: false, kind: 'adapter', interfaces: [{
    id: 'coding-plan', shaped: true,
    fields: [
      { id: 'window', type: 'select', options: ['session', 'weekly', 'monthly'] },
      { id: 'measure', type: 'select', options: ['used', 'remaining'] },
    ],
  }] },
  { id: 'deepseek', builtin: true, interfaces: [{ id: 'balance', shaped: true, fields: [{ id: 'includeBonus', type: 'boolean' }] }] },
  { id: 'system', builtin: true, interfaces: [{ id: 'clock', shaped: true, fields: [{ id: 'mode', type: 'select', options: ['time', 'date'] }, { id: 'label', type: 'text' }] }] },
]
const platformTypes = [volcengineArkPlatformType]

const base = {
  id: 'm1',
  label: '余额',
  preset: 'openrouter',
  request: { method: 'GET', path: '/api/v1/credits' },
  format: { kind: 'currency' },
  display: { type: 'text' },
  extract: { value: '$.data.balance' },
}

test('a valid definition passes', () => {
  assert.equal(validateDef(base, { presets }).ok, true)
})

test('refresh interval is optional and bounded', () => {
  assert.equal(validateDef(base, { presets }).ok, true, 'missing refresh uses the default')
  assert.equal(validateDef({ ...base, refresh: { intervalSec: 30 } }, { presets }).ok, true)
  assert.equal(validateDef({ ...base, refresh: { intervalSec: 86_400 } }, { presets }).ok, true)
  assert.equal(validateDef({ ...base, refresh: { intervalSec: 29 } }, { presets }).error.code, 'invalid-refresh')
  assert.equal(validateDef({ ...base, refresh: { intervalSec: 86_401 } }, { presets }).error.code, 'invalid-refresh')
  assert.equal(validateDef({ ...base, refresh: { intervalSec: '60' } }, { presets }).error.code, 'invalid-refresh')
  assert.equal(validateDef({ ...base, refresh: 60 }, { presets }).error.code, 'invalid-refresh')
})

test('identifier and label rules reject bad input', () => {
  assert.equal(validateDef({ ...base, id: 'Bad Id' }, { presets }).error.code, 'invalid-id')
  assert.equal(validateDef({ ...base, label: '' }, { presets }).error.code, 'invalid-label')
  assert.equal(validateDef({ ...base, label: 'x'.repeat(41) }, { presets }).error.code, 'invalid-label')
  assert.equal(validateDef(base, { presets, existing: [{ id: 'm1' }] }).error.code, 'duplicate-id')
})

test('a metadata item carries its own request definition', () => {
  assert.equal(validateDef({ ...base, request: undefined }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'PUT', path: '/x' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'GET', path: 'api/x' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'GET', path: '/x y' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'GET', path: '/x', query: { 'bad name': 'x' } } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'GET', path: '/x', query: { ok: 1 } } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, request: { method: 'GET', path: '/x', query: { period: '{p}' }, body: { big: 'x'.repeat(9000) } } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...base, interface: 'credits' }, { presets }).error.code, 'invalid-interface')
  assert.equal(validateDef({ ...base, fields: { period: 'x' } }, { presets }).error.code, 'invalid-fields')
})

test('built-in readouts keep their declared interface and fields', () => {
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: 'balance', fields: { includeBonus: true } }, { presets }).ok, true)
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: 'balance', fields: { includeBonus: 'yes' } }, { presets }).error.code, 'invalid-field')
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: 'balance', fields: { nope: true } }, { presets }).error.code, 'unknown-field')
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: 'nope' }, { presets }).error.code, 'unknown-interface')
  assert.equal(validateDef({ ...base, preset: 'deepseek', interface: undefined }, { presets }).error.code, 'unknown-interface')
  assert.equal(validateDef({ ...base, preset: 'system', interface: 'clock', fields: { mode: 'date', label: 'x' } }, { presets }).ok, true)
  assert.equal(validateDef({ ...base, preset: 'system', interface: 'clock', fields: { mode: 'year' } }, { presets }).error.code, 'invalid-field')
  assert.equal(validateDef({ ...base, preset: 'system', interface: 'clock', fields: { label: 1 } }, { presets }).error.code, 'invalid-field')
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

test('definition count is not capped', () => {
  const existing = Array.from({ length: 200 }, (_, index) => ({ id: `x${index}` }))
  assert.equal(validateDef(base, { presets, existing }).ok, true)
})

test('rows cards validate and are bounded', () => {
  const rowsLayout = {
    version: 2,
    revision: 1,
    zones: { 'top-right': { offsetX: 16, offsetY: 16 } },
    cards: [{
      id: 'c1',
      zone: 'top-right',
      rows: [
        { cells: [{ metric: 'm1' }, { metric: 'm2' }] },
        { cells: [{ metric: 'm1' }] },
      ],
    }],
  }
  assert.equal(validateLayout(rowsLayout).ok, true)
  const withRows = count => Array.from({ length: count }, () => ({ cells: [{ metric: 'm1' }] }))
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: withRows(4) }] }).ok, true)
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: withRows(5) }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: [] }] }).error.code, 'invalid-layout')
  const fourCells = [{ cells: [{ metric: 'm1' }, { metric: 'm2' }, { metric: 'm3' }, { metric: 'm4' }] }]
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: fourCells }] }).ok, true)
  const fiveCells = [{ cells: [{ metric: 'm1' }, { metric: 'm2' }, { metric: 'm3' }, { metric: 'm4' }, { metric: 'm5' }] }]
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: fiveCells }] }).error.code, 'invalid-layout')
  const nineCells = Array.from({ length: 3 }, () => ({ cells: [{ metric: 'm1' }, { metric: 'm1' }, { metric: 'm1' }] }))
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: nineCells }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: [{ cells: [] }] }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...rowsLayout, cards: [{ ...rowsLayout.cards[0], rows: [{ cells: [{}] }] }] }).error.code, 'invalid-layout')
  assert.equal(validateLayout({ ...rowsLayout, version: 3 }).error.code, 'invalid-layout')
})

test('cell content layout accepts inline and stacked only', () => {
  const layout = {
    version: 2,
    revision: 1,
    zones: {},
    cards: [{
      id: 'c1',
      zone: 'top-right',
      rows: [{ cells: [{ metric: 'm1', contentLayout: 'stacked' }, { metric: 'm2', contentLayout: 'inline' }] }],
    }],
  }
  assert.equal(validateLayout(layout).ok, true)
  const missing = { ...layout, cards: [{ ...layout.cards[0], rows: [{ cells: [{ metric: 'm1' }] }] }] }
  assert.equal(validateLayout(missing).ok, true, 'the layout is optional')
  const bad = { ...layout, cards: [{ ...layout.cards[0], rows: [{ cells: [{ metric: 'm1', contentLayout: 'diagonal' }] }] }] }
  const rejected = validateLayout(bad)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error.code, 'invalid-layout')
  assert.match(rejected.error.field, /contentLayout$/)
  const wrongType = { ...layout, cards: [{ ...layout.cards[0], rows: [{ cells: [{ metric: 'm1', contentLayout: 1 }] }] }] }
  assert.equal(validateLayout(wrongType).ok, false)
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

test('platform descriptors validate their connection and params only', () => {
  const platform = {
    id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai',
    auth: { type: 'bearer', secretRef: 'OR_KEY' },
    headers: { 'x-title': 'DSH' },
    params: [{ key: 'orgId', label: 'Org', type: 'text', value: '' }],
  }
  assert.equal(validatePlatform(platform).ok, true)
  assert.equal(validatePlatform({ ...platform, interfaces: [] }).ok, true, 'an empty interface list is ignored')
  assert.equal(validatePlatform({ ...platform, interfaces: [{ id: 'credits', label: 'C', method: 'GET', path: '/x' }] }).error.code, 'invalid-platform')
  assert.equal(validatePlatform({ ...platform, id: 'system' }, { builtin: ['system'] }).error.code, 'reserved-id')
  assert.equal(validatePlatform(platform, { existing: [{ id: 'openrouter' }] }).error.code, 'duplicate-id')
  assert.equal(validatePlatform({ ...platform, baseUrl: 'http://openrouter.ai' }).error.code, 'invalid-url')
  assert.equal(validatePlatform({ ...platform, baseUrl: 'https://user:pass@openrouter.ai' }).error.code, 'invalid-url')
  assert.equal(validatePlatform({ ...platform, auth: { type: 'oauth' } }).error.code, 'invalid-auth')
  assert.equal(validatePlatform({ ...platform, auth: { type: 'bearer', secretRef: '1bad' } }).error.code, 'invalid-auth')
  assert.equal(validatePlatform({ ...platform, auth: { type: 'header', secretRef: 'K', name: 'bad name' } }).error.code, 'invalid-auth')
  assert.equal(validatePlatform({ ...platform, headers: { 'bad name': 'x' } }).error.code, 'invalid-headers')
  assert.equal(validatePlatform({ ...platform, params: [{ key: 'orgId', label: 'Org', type: 'nope' }] }).error.code, 'invalid-params')
  assert.equal(validatePlatform({ ...platform, params: Array.from({ length: 9 }, (_, index) => ({ key: `k${index}`, label: 'x', type: 'text' })) }).error.code, 'invalid-params')
})

test('an adapter platform validates only its declared connection fields', () => {
  const platform = {
    id: 'ark', label: 'Ark', kind: 'adapter', adapter: 'volcengine-ark',
    baseUrl: 'https://open.volcengineapi.com',
    auth: { type: 'secret', secretRef: 'IC_ark' },
    params: [
      { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
      { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: 'AKLTexample' },
    ],
  }
  assert.equal(validatePlatform(platform, { platformTypes }).ok, true)
  assert.equal(validatePlatform({ ...platform, adapter: 'gone' }, { platformTypes }).error.code, 'unknown-adapter')
  assert.equal(validatePlatform({ ...platform, baseUrl: 'https://evil.example' }, { platformTypes }).error.code, 'fixed-base-url')
  assert.equal(validatePlatform({ ...platform, params: [platform.params[0]] }, { platformTypes }).error.code, 'missing-field')
  assert.equal(validatePlatform({ ...platform, params: [platform.params[1]] }, { platformTypes }).error.code, 'missing-field')
  assert.equal(validatePlatform({
    ...platform,
    params: [...platform.params, { key: 'extra', label: 'Extra', type: 'text', value: 'x' }],
  }, { platformTypes }).error.code, 'invalid-params')
  assert.equal(validatePlatform({
    ...platform,
    params: [{ ...platform.params[0], value: 'cn-shanghai' }, platform.params[1]],
  }, { platformTypes }).error.code, 'invalid-params')
  assert.equal(validatePlatform({ ...platform, auth: { type: 'bearer', secretRef: 'IC_ark' } }, { platformTypes }).error.code, 'invalid-auth')
  assert.equal(validatePlatform({ ...platform, auth: { type: 'secret', secretRef: '1bad' } }, { platformTypes }).error.code, 'invalid-auth')
  assert.equal(validatePlatform({ ...platform, headers: { 'x-a': 'b' } }, { platformTypes }).error.code, 'invalid-headers')
  assert.equal(validatePlatform({ ...platform, interfaces: [{ id: 'coding-plan' }] }, { platformTypes }).error.code, 'invalid-platform')
  assert.equal(validatePlatform({ ...platform, kind: 'other' }, { platformTypes }).error.code, 'invalid-kind')
  assert.equal(validatePlatform({
    id: 'x', label: 'X', baseUrl: 'https://x.example', adapter: 'volcengine-ark',
  }, { platformTypes }).error.code, 'invalid-adapter')
})

test('an adapter readout saves an interface and never a request', () => {
  const readout = {
    id: 'ark-session', label: 'Session', preset: 'ark', interface: 'coding-plan',
    fields: { window: 'session' }, format: { kind: 'percent' }, display: { type: 'bar' },
  }
  assert.equal(validateDef(readout, { presets }).ok, true)
  assert.equal(validateDef({ ...readout, request: { method: 'GET', path: '/x' } }, { presets }).error.code, 'invalid-request')
  assert.equal(validateDef({ ...readout, interface: 'nope' }, { presets }).error.code, 'unknown-interface')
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

test('built-in id prefixes are reserved', () => {
  assert.equal(validateDef({ ...base, id: 'sys-clock' }, { presets }).error.code, 'reserved-id')
  assert.equal(validateDef({ ...base, id: 'dsh-version' }, { presets }).error.code, 'reserved-id')
  assert.equal(validateDef({ ...base, id: 'my-sys-clock' }, { presets }).ok, true)
})

test('a shaped readout does not require an extraction path', () => {
  const weather = {
    id: 'w1', label: '温度', preset: 'wttr', interface: 'current-temp', fields: { city: '上海' },
    format: { kind: 'text' }, display: { type: 'text' },
  }
  const shapedPresets = [{ id: 'wttr', builtin: true, interfaces: [{ id: 'current-temp', shaped: true, fields: [{ id: 'city', type: 'text' }] }] }]
  assert.equal(validateDef(weather, { presets: shapedPresets }).ok, true)
  assert.equal(validateDef({
    id: 'w2', label: 'x', preset: 'openrouter',
    request: { method: 'GET', path: '/x' },
    format: { kind: 'text' }, display: { type: 'text' },
  }, { presets }).error.code, 'invalid-extract')
})

test('only declared text fields accept a reference object', () => {
  const refPresets = [{
    id: 'wttr',
    builtin: true,
    interfaces: [{
      id: 'current-temp',
      shaped: true,
      fields: [
        { id: 'city', type: 'text' },
        { id: 'mode', type: 'select', options: ['auto', 'fixed'] },
        { id: 'on', type: 'boolean' },
        { id: 'untagged' },
      ],
    }],
  }]
  const weather = {
    id: 'w1', label: '温度', preset: 'wttr', interface: 'current-temp', fields: { city: '上海' },
    format: { kind: 'text' }, display: { type: 'text' },
  }
  const check = fields => validateDef({ ...weather, fields }, { presets: refPresets })
  assert.equal(check({ city: { ref: 'sys-location' } }).ok, true)
  assert.equal(check({ city: { ref: 'gone' } }).ok, true, 'a missing target is allowed; it resolves at fetch time')
  assert.equal(check({ city: { ref: 'Bad Id' } }).error.code, 'invalid-field')
  assert.equal(check({ city: { ref: 'x', extra: 1 } }).error.code, 'invalid-field')
  assert.equal(check({ city: { ref: 1 } }).error.code, 'invalid-field')
  assert.equal(check({ mode: { ref: 'x' } }).error.code, 'invalid-field')
  assert.equal(check({ on: { ref: 'x' } }).error.code, 'invalid-field')
  assert.equal(check({ untagged: { ref: 'x' } }).error.code, 'invalid-field')
  assert.equal(check({ nope: { ref: 'x' } }).error.code, 'unknown-field')
})
