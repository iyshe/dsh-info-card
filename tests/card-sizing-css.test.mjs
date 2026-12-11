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
  assert.match(card, /padding:8px 10px/)
  assert.match(card, /border-radius:var\(--dsw-radius-md, 12px\)/)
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