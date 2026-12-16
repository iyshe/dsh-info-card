import test from 'node:test'
import assert from 'node:assert/strict'
import { formatScriptSource } from '../src/host/core/script-format.ts'

test('a one-line function is split into indented lines', () => {
  const formatted = formatScriptSource('async function (ctx) { const city = await ctx.params.city; const data = await ctx.request({ method: "GET", url: "https://wttr.in/" + city, acceptTextJson: true }); return String(data.current_condition[0].temp_C) }')
  assert.match(formatted, /^async function \(ctx\) \{\n/)
  assert.match(formatted, /\n  const city = await ctx\.params\.city;\n/)
  assert.match(formatted, /\n  return String\(data\.current_condition\[0\]\.temp_C\);\n\}$/)
  assert.match(formatted, /\n    method: "GET",\n/)
})

test('comments and unicode survive formatting', () => {
  const formatted = formatScriptSource('// weather\nasync function (ctx) { return "北京 °C" }')
  assert.match(formatted, /\/\/ weather/)
  assert.match(formatted, /北京 °C/)
})

test('invalid or non-function sources are rejected with invalid-script', () => {
  assert.throws(() => formatScriptSource('async function (ctx) {'), error => error.code === 'invalid-script')
  assert.throws(() => formatScriptSource('1 + 1'), error => error.code === 'invalid-script')
  assert.throws(() => formatScriptSource(''), error => error.code === 'invalid-script')
})
