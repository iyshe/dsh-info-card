import test from 'node:test'
import assert from 'node:assert/strict'
import { scriptRuntimeOf } from '../src/host/core/script-mode.ts'

test('a trailing node parameter selects Node for value and color functions', () => {
  assert.equal(scriptRuntimeOf('async function (ctx, node) { return process.version }', 'value'), 'node')
  assert.equal(scriptRuntimeOf('async function (value, ctx, node) { return "success" }', 'color'), 'node')
  assert.equal(scriptRuntimeOf('(ctx, node) => process.version', 'value'), 'node')
  assert.equal(scriptRuntimeOf('async (value, ctx, node) => "success"', 'color'), 'node')
  assert.equal(scriptRuntimeOf('function (ctx, node = null) { return 1 }', 'value'), 'node')
})

test('only the matching positional node binding selects Node', () => {
  assert.equal(scriptRuntimeOf('async function (ctx) { const node = 1; return node }', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (node, ctx) { return 1 }', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (ctx, other) { return 1 }', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (value, node, ctx) { return 1 }', 'color'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (ctx, ...node) { return 1 }', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (ctx, { node }) { return 1 }', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (ctx, [node]) { return 1 }', 'value'), 'quickjs')
})

test('parameter functions and malformed source stay on QuickJS', () => {
  assert.equal(scriptRuntimeOf('async function (ctx, node) { return 1 }', 'param'), 'quickjs')
  assert.equal(scriptRuntimeOf('async function (ctx, node) {', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('1 + 1', 'value'), 'quickjs')
  assert.equal(scriptRuntimeOf('', 'value'), 'quickjs')
})
