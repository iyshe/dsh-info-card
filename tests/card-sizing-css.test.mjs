import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const kit = readFileSync(new URL('../src/client/components/CardKit/kit.module.css', import.meta.url), 'utf8')
const strip = readFileSync(new URL('../src/client/components/SlotStrip/index.module.css', import.meta.url), 'utf8')
const blockOf = (css, pattern) => css.match(pattern)?.[1]

test('the card is one box: column flow, padding and a single radius', () => {
  const card = blockOf(kit, /\.card\{([^}]*)\}/)
  assert.ok(card)
  assert.match(card, /flex-direction:column/)
  assert.match(card, /padding:12px 16px/)
  assert.match(card, /gap:8px/)
  assert.match(card, /border-radius:var\(--dsw-radius-md, 12px\)/)
  assert.match(card, /overflow:hidden/, 'content never leaves the card box')
  assert.doesNotMatch(card, /box-shadow/)
  assert.doesNotMatch(kit, /\[data-ds-dark-theme\] \.card\{box-shadow/)
  assert.doesNotMatch(card, /transition:box-shadow/)
})

test('label and value carry a quiet hierarchy', () => {
  const label = blockOf(kit, /\.label\{([^}]*)\}/)
  const value = blockOf(kit, /\.value\{([^}]*)\}/)
  assert.match(label, /font-size:11\.5px/)
  assert.match(label, /line-height:15px/)
  assert.match(value, /font-size:13\.5px/)
  assert.match(value, /line-height:19px/)
  assert.match(value, /font-variant-numeric:tabular-nums/)
})

test('the hover drag handle is gone and no other drag chrome remains', () => {
  assert.doesNotMatch(kit, /\.handle/)
  assert.doesNotMatch(kit, /data-drag-handle/)
})

test('the capsule and inline shape variants are gone', () => {
  assert.doesNotMatch(kit, /data-shape/)
  assert.doesNotMatch(kit, /border-radius:999px;\}/)
})

test('cells in one row share the width without carrying card geometry', () => {
  const cell = blockOf(kit, /\.cell\{([^}]*)\}/)
  assert.ok(cell)
  assert.match(cell, /flex:1 1 0/)
  assert.match(cell, /min-width:0/)
  assert.doesNotMatch(cell, /(?:^|;)\s*(?:width|max-width)\s*:/)
  const grid = blockOf(kit, /\.rowgrid\{([^}]*)\}/)
  assert.match(grid, /display:flex/)
  assert.match(kit, /\.cell\+\.cell\{border-left:1px solid var\(--dsw-alias-border-l2\)\}/)
  assert.match(kit, /\.cell\{[^}]*justify-content:space-between/)
  assert.match(kit, /\.label\{[^}]*text-overflow:ellipsis/)
  assert.match(kit, /\.value\{[^}]*text-overflow:ellipsis/, 'a long readout truncates instead of overflowing')
  assert.match(kit, /\.value\{[^}]*min-width:0/)
})

test('cards never shrink and auto widths are intrinsic', () => {
  const card = blockOf(kit, /\.card\{([^}]*)\}/)
  assert.ok(card)
  assert.match(card, /flex:none/)
  assert.match(card, /width:max-content/)
  assert.match(card, /max-width:100%/)
  assert.match(card, /min-width:0/)
  assert.doesNotMatch(card, /min-width:150px/)
  assert.doesNotMatch(card, /max-width:300px/)
})

test('explicit axes override the default caps', () => {
  assert.match(kit, /\.card\[data-explicit-width\]\{max-width:none\}/)
  assert.match(kit, /\.card\[data-explicit-height\]\{overflow:hidden\}/)
})

test('slot strips follow the preset axis and overflow instead of squashing', () => {
  assert.match(strip, /\.slotstrip\[data-axis="column"\]\{flex-direction:column;/)
  assert.match(strip, /\.slotstrip\[data-axis="row"\]\{flex-direction:row;/)
  assert.match(strip, /\.slotstrip\[data-overflow-x="auto"\]\{overflow-x:auto\}/)
  assert.match(strip, /\.slotstrip\[data-overflow-y="auto"\]\{overflow-y:auto\}/)
})