import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const kit = readFileSync(new URL('../src/client/components/CardKit/kit.module.css', import.meta.url), 'utf8')
const metricCss = readFileSync(new URL('../src/client/components/Metric/index.module.css', import.meta.url), 'utf8')
const strip = readFileSync(new URL('../src/client/components/SlotStrip/index.module.css', import.meta.url), 'utf8')
const tiles = readFileSync(new URL('../src/client/pages/CardsPage/index.module.css', import.meta.url), 'utf8')
const blockOf = (css, pattern) => css.match(pattern)?.[1]

test('the card shell keeps one box while the body carries padding and clipping', () => {
  const card = blockOf(kit, /\.card\{([^}]*)\}/)
  assert.ok(card)
  assert.match(card, /flex-direction:column/)
  assert.doesNotMatch(card, /padding:/, 'the shell leaves layout padding to the body')
  assert.doesNotMatch(card, /overflow:hidden/, 'the shell lets the border title overhang')
  assert.match(kit, /\.rows\{[^}]*gap:8px/, 'rows keep their 8px vertical spacing')
  assert.match(card, /border-radius:var\(--dsw-radius-md, 12px\)/)
  const body = blockOf(kit, /\.body\{([^}]*)\}/)
  assert.ok(body)
  assert.match(body, /padding:12px 16px/)
  assert.match(body, /flex:1 1 auto/)
  assert.match(body, /min-height:0/)
  assert.match(body, /overflow:hidden/, 'content never leaves the card box')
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

test('the card title is a quiet single line that clears the action buttons', () => {
  const title = blockOf(kit, /\.title\{([^}]*)\}/)
  assert.ok(title)
  assert.match(title, /position:absolute/)
  assert.match(title, /top:0/)
  assert.match(title, /left:12px/)
  assert.match(title, /transform:translateY\(-50%\)/)
  assert.match(title, /background:var\(--dsh-ip-surface\)/)
  assert.match(title, /padding:0 4px/)
  assert.match(title, /max-width:calc\(100% - 54px\)/)
  assert.match(title, /font-size:10px/)
  assert.match(title, /line-height:14px/)
  assert.match(title, /font-weight:500/)
  assert.match(title, /letter-spacing:\.02em/)
  assert.match(title, /color:var\(--dsw-alias-label-secondary\)/)
  assert.match(title, /white-space:nowrap/)
  assert.match(title, /text-overflow:ellipsis/)
  assert.doesNotMatch(title, /margin/)
  assert.match(kit, /\.stack:not\(\[data-zone="composer-dock"\]\):has\(\[data-card-title\]\)\{padding-top:7px\}/, 'a stack reserves room for the overhanging title')
  assert.match(strip, /\.slotstrip:has\(\[data-card-title\]\)\{padding-top:7px\}/, 'a slot strip reserves room for the overhanging title')
  assert.match(tiles, /\.tilebox:has\(\[data-card-title\]\)\{padding-top:7px\}/, 'a preview tile reserves room for the overhanging title')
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

test('explicit width keeps its cap while height clipping lives on the body', () => {
  assert.match(kit, /\.card\[data-explicit-width\]\{max-width:none\}/)
  assert.match(kit, /\.body\{[^}]*overflow:hidden/)
  assert.doesNotMatch(kit, /\.card\[data-explicit-height\]\{overflow:hidden\}/)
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

test('a progress bar fills the remaining readout width with a minimum width', () => {
  assert.match(metricCss, /\.bar\{[^}]*flex:1 1 0/)
  assert.match(metricCss, /\.bar\{[^}]*min-width:48px/)
  assert.doesNotMatch(metricCss, /\.bar>i/)
  assert.match(kit, /\.cell \[data-bar-readout\]\{[^}]*flex:1 1 auto/)
  assert.match(kit, /\.cell\[data-cell-layout="stacked"\] \[data-bar-readout\]\{[^}]*width:100%/)
  assert.match(metricCss, /\[data-bar-readout\]>:not\(\.bar\)\{flex-shrink:0\}/)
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
