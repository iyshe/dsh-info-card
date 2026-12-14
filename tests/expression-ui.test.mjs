import test from 'node:test'
import assert from 'node:assert/strict'
import { completionAt, applyCompletion, callContextAt, expressionType } from '../src/client/app/expression-ui.ts'

const MODEL = {
  functions: [
    {
      id: 'sum', label: 'Sum',
      inputs: [
        { name: 'a', label: 'A', type: 'number', required: true },
        { name: 'b', label: 'B', type: 'number', required: true },
        { name: 'rest', label: 'More', type: 'number', rest: true },
      ],
      output: 'number',
    },
    {
      id: 'weather', label: 'Weather',
      inputs: [{ name: 'city', label: 'City', type: 'text', required: true }],
      output: 'text',
    },
  ],
  platforms: [{ id: 'demo', label: 'Demo', params: [{ key: 'region', label: 'Region', type: 'text' }] }],
}

test('typing $ lists functions, platforms and env', () => {
  const result = completionAt('$', 1, MODEL)
  assert.equal(result.mode, 'root')
  assert.ok(result.items.some(item => item.kind === 'function' && item.id === 'sum'))
  assert.ok(result.items.some(item => item.kind === 'platform' && item.id === 'demo'))
  assert.ok(result.items.some(item => item.kind === 'env'))
})

test('typing after $ filters items', () => {
  const result = completionAt('$we', 3, MODEL)
  assert.deepEqual(result.items.map(item => item.id), ['weather'])
})

test('typing a platform dot lists its parameters', () => {
  const result = completionAt('$demo.', 6, MODEL)
  assert.equal(result.mode, 'params')
  assert.equal(result.platform, 'demo')
  assert.deepEqual(result.items.map(item => item.key), ['region'])
})

test('inserting a function places the caret inside the parentheses', () => {
  const context = completionAt('$su', 3, MODEL)
  const item = context.items.find(entry => entry.id === 'sum')
  const result = applyCompletion('$su', 3, context, item)
  assert.equal(result.value, '$sum()')
  assert.equal(result.caret, 5)
})

test('inserting a platform opens parameter completion', () => {
  const context = completionAt('$de', 3, MODEL)
  const item = context.items.find(entry => entry.kind === 'platform')
  const result = applyCompletion('$de', 3, context, item)
  assert.equal(result.value, '$demo.')
  assert.equal(result.caret, 6)
  const next = completionAt(result.value, result.caret, MODEL)
  assert.equal(next.mode, 'params')
})

test('inserting a parameter replaces the whole token', () => {
  const context = completionAt('$demo.re', 8, MODEL)
  const item = context.items[0]
  const result = applyCompletion('$demo.re', 8, context, item)
  assert.equal(result.value, '$demo.region')
  assert.equal(result.caret, 12)
})

test('the call context reports the function and current argument', () => {
  const call = callContextAt('$sum(1, ', 8, MODEL.functions)
  assert.equal(call.fn, 'sum')
  assert.equal(call.argIndex, 1)
  assert.equal(call.spec.inputs.length, 3)
  assert.equal(callContextAt('$sum(1, 2)', 5, MODEL.functions).argIndex, 0)
  assert.equal(callContextAt('plain text', 4, MODEL.functions), undefined)
})

test('expression type analysis powers the editor badge', () => {
  assert.deepEqual(expressionType('$sum(1, 2)', MODEL), { ok: true, type: 'number', label: 'number' })
  assert.equal(expressionType('$demo.region', MODEL).type, 'text')
  assert.equal(expressionType('$nope()', MODEL).ok, false)
  assert.equal(expressionType('$sum("x", 1)', MODEL).error.code, 'invalid-arg-type')
  assert.equal(expressionType('$sum(', MODEL).error.code, 'invalid-expression')
})
