import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/client/app/global.css', import.meta.url), 'utf8')
const blockOf = pattern => css.match(pattern)?.[1]

test('shape classes carry no geometry', () => {
  for (const shape of ['rows', 'inline', 'pill']) {
    const block = blockOf(new RegExp(`\\[data-shape="${shape}"\\][^{}]*\\{([^}]*)\\}`))
    assert.ok(block, `${shape} shape rule exists`)
    assert.doesNotMatch(
      block,
      /(?:^|;)\s*(?:width|height|max-width|min-width)\s*:/,
      `${shape} shape must not carry geometry`,
    )
  }
})

test('the old compact/pill geometry is gone', () => {
  assert.doesNotMatch(css, /\[data-compact/)
  assert.doesNotMatch(css, /\[data-pill/)
  assert.doesNotMatch(css, /\.dsh-ip-footerstrip \.dsh-ip-card\{max-width:180px\}/)
  assert.doesNotMatch(css, /\.dsh-ip-slotcell/)
  assert.doesNotMatch(css, /flex:1 1 0/)
})

test('cards never shrink and auto widths are intrinsic', () => {
  const card = blockOf(/\.dsh-ip-card\{([^}]*)\}/)
  assert.ok(card)
  assert.match(card, /flex:none/)
  assert.match(card, /width:max-content/)
  assert.match(card, /max-width:100%/)
  assert.match(card, /min-width:0/)
  assert.doesNotMatch(card, /min-width:150px/)
  assert.doesNotMatch(card, /max-width:300px/)
})

test('explicit axes override the default caps', () => {
  assert.match(css, /\.dsh-ip-card\[data-explicit-width\]\{max-width:none\}/)
  assert.match(css, /\.dsh-ip-card\[data-explicit-height\]\{overflow:hidden\}/)
})

test('slot strips follow the preset axis and overflow instead of squashing', () => {
  assert.match(css, /\.dsh-ip-slotstrip\[data-axis="column"\]\{flex-direction:column;/)
  assert.match(css, /\.dsh-ip-slotstrip\[data-axis="row"\]\{flex-direction:row;/)
  assert.match(css, /\.dsh-ip-slotstrip\[data-overflow-x="auto"\]\{overflow-x:auto\}/)
  assert.match(css, /\.dsh-ip-slotstrip\[data-overflow-y="auto"\]\{overflow-y:auto\}/)
})