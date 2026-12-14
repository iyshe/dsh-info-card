import test from 'node:test'
import assert from 'node:assert/strict'
import { extractFields, finalizeMetric, normalizeDirection } from '../src/host/core/extract.ts'
import { validateDef } from '../src/host/core/validate.ts'

const platforms = [{ id: 'http', builtin: false, params: [] }]

const def = {
  id: 'q1',
  label: '报价',
  platform: 'http',
  value: { kind: 'request', method: 'GET', url: 'https://api.test/quote' },
  format: { kind: 'text' },
  display: { type: 'text' },
  extract: { value: '$.price', direction: '$.change' },
}

test('direction values normalize onto three states', () => {
  assert.equal(normalizeDirection('up'), 'up')
  assert.equal(normalizeDirection('Rising'), 'up')
  assert.equal(normalizeDirection('+1.08%'), 'up')
  assert.equal(normalizeDirection(-0.63), 'down')
  assert.equal(normalizeDirection('-0.63%'), 'down')
  assert.equal(normalizeDirection(0), 'flat')
  assert.equal(normalizeDirection('0.00%'), 'flat')
  assert.equal(normalizeDirection('weird'), undefined)
  assert.equal(normalizeDirection(null), undefined)
  assert.equal(normalizeDirection(Number.NaN), undefined)
})

test('a direction path is allowed and flows into the metric', () => {
  const checked = validateDef(def, { platforms })
  assert.equal(checked.ok, true, checked.error?.message)

  const fields = extractFields(def, { price: '1542.00 +1.08%', change: '+1.08%' })
  const metric = finalizeMetric(def, fields, 1_000)
  assert.equal(metric.direction, 'up')
  assert.equal(metric.kind, 'text')
  assert.equal(metric.text, '1542.00 +1.08%')
})

test('a malformed direction path is rejected', () => {
  const broken = { ...def, extract: { value: '$.price', direction: '$.change[' } }
  assert.equal(validateDef(broken, { platforms }).error.code, 'invalid-path')
})

test('a metric without direction keeps its default shape', () => {
  const plain = { ...def, extract: { value: '$.price' } }
  const metric = finalizeMetric(plain, extractFields(plain, { price: '12.00' }), 1_000)
  assert.equal(Object.prototype.hasOwnProperty.call(metric, 'direction'), false)
  assert.equal(metric.display.type, 'text')
  assert.equal(metric.kind, 'text')
})

test('a flat direction is preserved instead of dropped', () => {
  const flat = { ...def, extract: { value: '$.price', direction: '$.change' } }
  const metric = finalizeMetric(flat, extractFields(flat, { price: '0.00', change: '0.00%' }), 1_000)
  assert.equal(metric.direction, 'flat')
})
