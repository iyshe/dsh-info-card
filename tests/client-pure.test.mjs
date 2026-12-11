import test from 'node:test'
import assert from 'node:assert/strict'
import { makeT, DICT } from '../src/client/app/i18n.ts'
import { compact, countdown, relative, toneFor } from '../src/client/app/format.ts'
import { ALIGN_X, cardCustomStyle, cardWidthStyle, colorValueOrEmpty, HEX_COLOR } from '../src/client/components/style.ts'
import { cardAnchor, effectiveAnchor, sortSlotCards } from '../src/client/app/constants.ts'

test('i18n resolves both dictionaries and falls back to the key', () => {
  assert.equal(makeT('zh')( 'cards'), '卡片')
  assert.equal(makeT('en-US')('cards'), 'Cards')
  assert.equal(makeT('zh')('missing-key'), 'missing-key')
  assert.ok(Object.keys(DICT.zh).length > 0)
})

test('formatting helpers keep their existing output shape', () => {
  assert.equal(compact(9999), '9999')
  assert.equal(compact(12000), '12K')
  assert.equal(compact(1200000), '1.2M')
  assert.equal(relative(makeT('en'), 1_000, 1_000 + 120_000), '2m ago')
  assert.equal(countdown(1_000 + 90_000, 1_000, makeT('en')), '1m')
  assert.equal(toneFor(10, { thresholds: [] }), 'var(--dsw-alias-brand-primary)')
  assert.equal(toneFor(50, { thresholds: [80] }), 'var(--dsw-alias-brand-primary)')
  assert.equal(toneFor(85, { thresholds: [80] }), 'var(--dsw-alias-state-warn-primary)')
  assert.equal(toneFor(100, { thresholds: [80, 95] }), 'var(--dsw-alias-state-error-primary)')
})

test('color validation only accepts authored hex values', () => {
  for (const value of ['#fff', '#ffffff', '#ffffffaa']) {
    assert.ok(HEX_COLOR.test(value))
    assert.equal(colorValueOrEmpty(value), value)
  }
  for (const value of ['', '#12', 'red', 'ffffff', '#gggggg', null, undefined]) {
    assert.equal(colorValueOrEmpty(value), '')
  }
})

test('card style maps custom colors into scoped variables', () => {
  assert.deepEqual(cardCustomStyle({}), {})
  assert.deepEqual(cardCustomStyle({ colors: { background: '', text: '' } }), {})
  const style = cardCustomStyle({ colors: { background: '#112233', text: '#aabbcc' } })
  assert.equal(style['--dsh-ip-card-bg'], '#112233')
  assert.equal(style['--dsh-ip-glow'], '#112233')
  assert.equal(style.color, '#aabbcc')
  assert.equal(style['--dsw-alias-brand-primary'], '#aabbcc')
  assert.match(style['--dsw-alias-label-secondary'], /^color-mix\(in srgb, #aabbcc 78%, transparent\)$/)
  assert.equal(style['--dsw-alias-label-primary'], undefined)
})

test('card width and alignment helpers keep unit semantics', () => {
  assert.equal(cardWidthStyle({}), undefined)
  assert.equal(cardWidthStyle({ width: { unit: 'auto', value: 240 } }), undefined)
  assert.equal(cardWidthStyle({ width: { unit: 'px', value: 240 } }), '240px')
  assert.equal(cardWidthStyle({ width: { unit: '%', value: 100 } }), '100%')
  assert.deepEqual(ALIGN_X, { left: 'flex-start', center: 'center', right: 'flex-end' })
})

test('anchor helpers migrate legacy zones and fall back when a slot is unavailable', () => {
  assert.deepEqual(cardAnchor({ zone: 'top-left' }), { kind: 'floating', zone: 'top-left' })
  assert.deepEqual(cardAnchor({ zone: 'composer-dock' }), { kind: 'slot', slot: 'conversation.composer.dock', order: 0, fallback: 'hide' })
  assert.deepEqual(cardAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', order: 2 } }), { kind: 'slot', slot: 'shell.bottom', order: 2 })
  assert.deepEqual(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'float' }, zone: 'top-left' }, {}), { kind: 'floating', zone: 'top-left' })
  assert.equal(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'hide' } }, {}), undefined)
  assert.deepEqual(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'bottom' } }, {}), { kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide' })
  const sorted = sortSlotCards([
    { id: 'b', anchor: { kind: 'slot', slot: 'shell.bottom', order: 2 } },
    { id: 'a', anchor: { kind: 'slot', slot: 'shell.bottom', order: 1 } },
  ])
  assert.deepEqual(sorted.map(card => card.id), ['a', 'b'])
})