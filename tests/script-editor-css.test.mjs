import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/client/components/ScriptEditor/index.module.css', import.meta.url), 'utf8')
const source = readFileSync(new URL('../src/client/components/ScriptEditor/index.tsx', import.meta.url), 'utf8')

test('the script editor stylesheet stays a local CSS module', () => {
  assert.match(css, /\.wrap\s*\{[^}]*min-width:\s*0/)
  assert.match(css, /\.editor\s*\{[^}]*min-width:\s*0/)
  assert.doesNotMatch(css, /(^|[},])\s*(body|html|:root)\s*\{/m, 'no host-global selectors')
  assert.doesNotMatch(css, /:global\(/, 'no escaped global class names')
})

test('the script editor follows host theme variables and wraps long lines', () => {
  assert.match(source, /--dsw-alias-label-primary/)
  assert.match(source, /--dsw-alias-bg-layer-1/)
  assert.match(source, /EditorView\.lineWrapping/)
  assert.match(source, /maxHeight: '280px'/)
  assert.match(source, /overflow: 'auto'/)
})

test('the editor keeps native JavaScript completion sources alongside the ctx source', () => {
  assert.match(source, /javascriptLanguage\.data\.of\(\{ autocomplete: completionSource \}\)/)
  assert.doesNotMatch(source, /autocompletion\(\{\s*override:/)
})
