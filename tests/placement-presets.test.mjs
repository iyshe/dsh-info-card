import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PLACEMENT_IDS,
  PLACEMENT_PRESETS,
  PLACEMENT_TOKENS,
  cardShape,
  describePreset,
  placementAlign,
  presetFor,
  resolveCardBox,
} from '../src/client/app/placement-presets.ts'
import { FLOATING_ZONES, SLOT_KEYS } from '../src/client/app/constants.ts'

const fourRows = {
  id: 'c-four', layout: 'rows', metrics: ['a', 'b', 'c', 'd'],
  width: { unit: 'auto', value: 240 }, height: { unit: 'auto', value: 96 },
  align: { horizontal: 'left', vertical: 'top' },
}
const oneRow = {
  id: 'c-one', layout: 'rows', metrics: ['a'],
  width: { unit: 'auto', value: 240 }, height: { unit: 'auto', value: 96 },
  align: { horizontal: 'left', vertical: 'top' },
}
const sidebar = PLACEMENT_PRESETS['sidebar.footer.action']
const bottom = PLACEMENT_PRESETS['shell.bottom']
const inputDock = PLACEMENT_PRESETS['conversation.input.dock']

test('every placement has exactly one preset', () => {
  assert.equal(PLACEMENT_IDS.length, 11)
  assert.equal(new Set(PLACEMENT_IDS).size, PLACEMENT_IDS.length)
  assert.deepEqual(Object.keys(PLACEMENT_PRESETS).sort(), [...PLACEMENT_IDS].sort())
  for (const id of PLACEMENT_IDS) {
    assert.equal(PLACEMENT_PRESETS[id]?.id, id, id)
  }
  for (const zone of FLOATING_ZONES) assert.ok(PLACEMENT_PRESETS[zone], zone)
  for (const slot of SLOT_KEYS) assert.ok(PLACEMENT_PRESETS[slot], slot)
  assert.ok(PLACEMENT_PRESETS['sidebar.footer.action#rail'])
  assert.ok(PLACEMENT_PRESETS.preview)
})

test('presetFor maps anchors, the rail variant and the preview fallback', () => {
  assert.equal(presetFor({ kind: 'floating', zone: 'top-right' }).id, 'top-right')
  assert.equal(presetFor({ kind: 'floating', zone: 'composer-dock' }).id, 'conversation.composer.dock')
  assert.equal(presetFor({ kind: 'free', x: 1, y: 2 }).id, 'free')
  assert.equal(presetFor({ kind: 'slot', slot: 'shell.bottom' }).id, 'shell.bottom')
  assert.equal(presetFor({ kind: 'slot', slot: 'sidebar.footer.action' }).id, 'sidebar.footer.action')
  assert.equal(
    presetFor({ kind: 'slot', slot: 'sidebar.footer.action' }, { wide: false }).id,
    'sidebar.footer.action#rail',
  )
  assert.equal(presetFor(undefined).id, 'preview')
  assert.equal(presetFor({ kind: 'slot', slot: 'unknown' }).id, 'preview')
})

test('auto turns into fill in vertical placements and content in horizontal ones', () => {
  const vertical = resolveCardBox(fourRows, sidebar)
  assert.equal(vertical.width, '100%')
  assert.equal(vertical.height, undefined)
  assert.equal(vertical.explicitWidth, false)
  assert.equal(vertical.explicitHeight, false)
  assert.equal(vertical.shape, 'rows')

  const wide = resolveCardBox(fourRows, sidebar, { referenceWidth: 360 })
  assert.equal(wide.width, '360px')

  const horizontal = resolveCardBox(fourRows, bottom)
  assert.equal(horizontal.width, undefined)
  assert.equal(horizontal.height, undefined)

  const dock = resolveCardBox(fourRows, inputDock)
  assert.equal(dock.width, '100%', 'the input dock is a vertical region')
})

test('explicit axes are preserved and never read the preset', () => {
  const fixed = resolveCardBox({ ...fourRows, width: { unit: 'px', value: 320 }, height: { unit: 'px', value: 96 } }, sidebar)
  assert.equal(fixed.width, '320px')
  assert.equal(fixed.height, '96px')
  assert.equal(fixed.explicitWidth, true)
  assert.equal(fixed.explicitHeight, true)

  const oneAxis = resolveCardBox({ ...fourRows, width: { unit: 'px', value: 320 } }, sidebar)
  assert.equal(oneAxis.width, '320px')
  assert.equal(oneAxis.height, undefined, 'auto height still uses the preset')

  const half = resolveCardBox({ ...fourRows, width: { unit: '%', value: 50 } }, sidebar)
  assert.equal(half.width, '50%')
  const halfPreview = resolveCardBox({ ...fourRows, width: { unit: '%', value: 50 } }, sidebar, { referenceWidth: 360 })
  assert.equal(halfPreview.width, '180px')
})

test('explicit height on a rows card becomes a rows box, not a giant pill', () => {
  const pill = resolveCardBox(oneRow, sidebar)
  assert.equal(pill.shape, 'pill')
  assert.equal(pill.height, undefined)

  const fixed = resolveCardBox({ ...oneRow, height: { unit: 'px', value: 110 } }, sidebar)
  assert.equal(fixed.shape, 'rows')
  assert.equal(fixed.height, '110px')
  assert.equal(fixed.width, '100%')
})

test('cardShape is a card property, not a placement property', () => {
  assert.equal(cardShape({ layout: 'inline', metrics: ['a'] }), 'inline')
  assert.equal(cardShape({ layout: 'inline', metrics: ['a'] }, { explicitHeight: true }), 'inline')
  assert.equal(cardShape({ layout: 'rows', metrics: ['a'] }), 'pill')
  assert.equal(cardShape({ layout: 'rows', metrics: ['a'] }, { explicitHeight: true }), 'rows')
  assert.equal(cardShape({ layout: 'rows', metrics: ['a', 'b'] }), 'rows')
  assert.equal(cardShape({ layout: 'rows', metrics: [] }), 'rows')
})

test('placement alignment follows the strip axis', () => {
  const rightTop = { align: { horizontal: 'right', vertical: 'top' } }
  assert.deepEqual(placementAlign(rightTop, bottom), { alignSelf: 'flex-start', marginInlineStart: 'auto' })
  assert.deepEqual(placementAlign(rightTop, bottom, { single: false }), { alignSelf: 'flex-start' })
  assert.deepEqual(placementAlign(rightTop, sidebar), { alignSelf: 'flex-end' })
  assert.deepEqual(placementAlign({}, sidebar), { alignSelf: 'flex-start' })
  assert.deepEqual(placementAlign({}, PLACEMENT_PRESETS.free), {})
})

test('describePreset names the placement and both auto axes', () => {
  const t = key => key
  assert.equal(
    describePreset(sidebar, t),
    'autoPreset — slotSidebarFooter: autoFillWidth × autoContentHeight',
  )
  assert.equal(
    describePreset(bottom, t),
    'autoPreset — slotBottom: autoContentWidth × autoContentHeight',
  )
  assert.equal(
    describePreset(sidebar, t, { width: true, height: false }),
    'autoPreset — slotSidebarFooter: autoFillWidth',
  )
  assert.equal(
    describePreset(sidebar, t, { width: false, height: true }),
    'autoPreset — slotSidebarFooter: autoContentHeight',
  )
  assert.match(describePreset(PLACEMENT_PRESETS['sidebar.footer.action#rail'], t), /presetSidebarRail/)
  assert.equal(PLACEMENT_TOKENS.previewWidth, 360)
  assert.equal(PLACEMENT_TOKENS.railWidth, 24)
})