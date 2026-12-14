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

test('the label stays quiet while the value carries the readout', () => {
  const label = blockOf(kit, /\.label\{([^}]*)\}/)
  const value = blockOf(kit, /\.value\{([^}]*)\}/)
  assert.match(label, /font-size:11px/)
  assert.match(label, /line-height:15px/)
  assert.match(value, /font-size:14px/)
  assert.match(value, /line-height:18px/)
  assert.match(value, /font-weight:600/, 'the readout is heavier than the label')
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
  // Cells no longer carry a hairline divider between them.
  assert.doesNotMatch(kit, /\.cell\+\.cell\{border-left/)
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

test('a stacked cell puts the label above the readout without changing row geometry', () => {
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\]\{[^}]*flex-direction:column/)
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\]\{[^}]*align-items:flex-start/)
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\]\{[^}]*gap:0/)
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\] \.label\{[^}]*max-width:100%/)
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\] \.value\{[^}]*text-align:left/)
  assert.match(kit, /\.cell\{[^}]*flex:1 1 0/, 'stacked cells still share the row width')
  assert.doesNotMatch(kit, /\.cell\+\.cell\{border-left/, 'no cell divider is introduced by stacking')
})

test('prose readouts use the interface font while numbers keep the code stack', () => {
  const rule = blockOf(kit, /\.value\[data-kind="text"\]\{([^}]*)\}/)
  assert.ok(rule)
  assert.match(rule, /font-family:inherit/)
  assert.match(rule, /font-variant-numeric:normal/)
  assert.match(rule, /font-weight:500/)
  assert.match(rule, /font-size:14px/)
  assert.match(rule, /line-height:18px/)
  assert.match(kit, /\.value\{[^}]*font-variant-numeric:tabular-nums/, 'numeric readouts keep tabular figures')
})

test('the card refresh action spins only while busy and stops under reduced motion', () => {
  assert.match(kit, /\.card \.actions\{[^}]*position:absolute[^}]*right:0[^}]*top:0/)
  assert.match(kit, /\.card:hover \.actions,\.card:focus-within \.actions\{opacity:\.85\}/)
  assert.match(kit, /\.card \.refresh\[aria-busy="true"\] svg\{animation:dsh-ip-spin \.7s linear infinite\}/)
  assert.match(kit, /@keyframes dsh-ip-spin\{to\{transform:rotate\(360deg\)\}\}/)
  assert.match(kit, /@media \(prefers-reduced-motion: reduce\)/)
  assert.match(kit, /\.card \.refresh\[aria-busy="true"\] svg\{animation:none!important\}/)
  assert.match(kit, /@media \(hover: none\)\{\s*\.card \.actions\{opacity:\.85\}/)
})

test('slot strips follow the preset axis and overflow instead of squashing', () => {
  assert.match(strip, /\.slotstrip\[data-axis="column"\]\{flex-direction:column;/)
  assert.match(strip, /\.slotstrip\[data-axis="row"\]\{flex-direction:row;/)
  assert.match(strip, /\.slotstrip\[data-overflow-x="auto"\]\{overflow-x:auto\}/)
  assert.match(strip, /\.slotstrip\[data-overflow-y="auto"\]\{overflow-y:auto\}/)
})
