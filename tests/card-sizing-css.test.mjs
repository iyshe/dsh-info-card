import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const kit = readFileSync(new URL('../src/client/components/CardKit/kit.module.css', import.meta.url), 'utf8')
const strip = readFileSync(new URL('../src/client/components/SlotStrip/index.module.css', import.meta.url), 'utf8')
const blockOf = (css, pattern) => css.match(pattern)?.[1]

test('shape classes carry no geometry', () => {
  for (const shape of ['rows', 'inline', 'pill']) {
    const block = blockOf(kit, new RegExp(`\\[data-shape="${shape}"\\][^{}]*\\{([^}]*)\\}`))
    assert.ok(block, `${shape} shape rule exists`)
    assert.doesNotMatch(
      block,
      /(?:^|;)\s*(?:width|height|max-width|min-width)\s*:/,
      `${shape} shape must not carry geometry`,
    )
  }
})

test('the old compact/pill geometry is gone', () => {
  for (const css of [kit, strip]) {
    assert.doesNotMatch(css, /\[data-compact/)
    assert.doesNotMatch(css, /\[data-pill/)
    assert.doesNotMatch(css, /\.slotcell/)
    assert.doesNotMatch(css, /flex:1 1 0/)
  }
  assert.doesNotMatch(kit, /\.footerstrip \.card\{max-width:180px\}/)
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