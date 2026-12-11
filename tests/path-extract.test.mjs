import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePath, getPath } from '../src/host/core/path.ts'
import { extractFields, finalizeMetric } from '../src/host/core/extract.ts'
import { formatCurrency, formatCompact } from '../src/host/core/format.ts'

test('parsePath accepts the documented subset', () => {
  assert.deepEqual(parsePath('$.data.quota[\'5h\'].used'), ['data', 'quota', '5h', 'used'])
  assert.deepEqual(parsePath('$[0].a'), [0, 'a'])
  assert.deepEqual(parsePath('$'), [])
  assert.equal(parsePath('$.'), null)
  assert.equal(parsePath('data.a'), null)
  assert.equal(parsePath('$.a['), null)
  assert.equal(parsePath('$.a[foo]'), null)
})

test('getPath reports missing members', () => {
  const root = { data: { list: [{ v: 1 }] } }
  assert.deepEqual(getPath(root, ['data', 'list', 0, 'v']), { found: true, value: 1 })
  assert.equal(getPath(root, ['data', 'nope']).found, false)
  assert.equal(getPath(root, ['data', 'list', 9]).found, false)
})

const percentDef = {
  id: 'm1', label: '5h', preset: 'openrouter',
  format: { kind: 'percent' }, display: { type: 'bar', options: { decimals: 1 } },
  extract: { value: '$.used', limit: '$.limit', derive: 'ratio' },
}

test('percent ratio shapes a clamped bar value', () => {
  const fields = extractFields(percentDef, { used: 82, limit: 100 })
  const metric = finalizeMetric(percentDef, fields, 1)
  assert.equal(metric.status, 'ok')
  assert.equal(metric.percent, 82)
  assert.equal(metric.text, '82.0%')
})

test('remainingPercent inverts the ratio', () => {
  const def = { ...percentDef, extract: { value: '$.used', limit: '$.limit', derive: 'remainingPercent' } }
  const metric = finalizeMetric(def, extractFields(def, { used: 20, limit: 100 }), 1)
  assert.equal(metric.percent, 80)
})

test('missing paths and zero limits are rejected', () => {
  assert.throws(() => extractFields(percentDef, { used: 1 }), error => error.code === 'invalid-path')
  assert.throws(() => finalizeMetric(percentDef, extractFields(percentDef, { used: 1, limit: 0 }), 1), error => error.code === 'invalid-value')
})

test('sum derives across an array', () => {
  const def = {
    id: 'm2', label: 'sum', preset: 'openrouter', format: { kind: 'tokens' }, display: { type: 'text' },
    extract: { value: '$.items', derive: 'sum' },
  }
  const metric = finalizeMetric(def, extractFields(def, { items: [1, 2, 3] }), 1)
  assert.equal(metric.value, 6)
  assert.equal(metric.text, '6')
})

test('boolean, text and link kinds shape their payloads', () => {
  const booleanDef = { id: 'b', label: 'v', preset: 'openrouter', format: { kind: 'boolean' }, display: { type: 'switch' }, extract: { value: '$.v' } }
  assert.equal(finalizeMetric(booleanDef, extractFields(booleanDef, { v: true }), 1).text, 'on')
  const textDef = { id: 't', label: 'v', preset: 'openrouter', format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.v' } }
  assert.equal(finalizeMetric(textDef, extractFields(textDef, { v: 'hello' }), 1).text, 'hello')
  const linkDef = { id: 'l', label: 'v', preset: 'volcengine', format: { kind: 'link' }, display: { type: 'link' }, link: { url: 'https://example.com/u' } }
  const link = finalizeMetric(linkDef, { link: 'https://example.com/u' }, 1)
  assert.equal(link.status, 'link')
  assert.equal(link.link.url, 'https://example.com/u')
})

test('currency formatting follows the platform rules', () => {
  assert.equal(formatCurrency('0'), '¥0.00')
  assert.equal(formatCurrency('0.005'), '<¥0.01')
  assert.equal(formatCurrency('1234.567'), '¥1,234.56')
  assert.equal(formatCurrency('-0.004'), '-¥0.01')
  assert.equal(formatCurrency('12.34', '$'), '$12.34')
  assert.equal(formatCompact(12_400), '12.4K')
  assert.equal(formatCompact(1_200_000), '1.2M')
})