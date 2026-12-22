import test from 'node:test'
import assert from 'node:assert/strict'
import { makeT, DICT, errorLabel, reasonLabel, statusLabel } from '../src/client/app/i18n.ts'
import { attentionDefs, barPercentText, DEFAULT_GAUGE_SIZE, GAUGE_SIZE_PX, GAUGE_SIZES, gaugeSizeOf, isGaugeSize, isRowActivation, nextRefreshDelay, relative, settingsDirty, statusTone, summarize, valueColor } from '../src/client/app/format.ts'
import { ALIGN_X, cardCustomStyle, colorValueOrEmpty, HEX_COLOR } from '../src/client/components/style.ts'
import { PLACEMENT_PRESETS, resolveCardBox } from '../src/client/app/placement-presets.ts'
import { previewScale } from '../src/client/components/scale.ts'
import {
  cardAnchor, effectiveAnchor, insertionIndex, reorderZoneCards, SORT_BUFFER,
  sanitizeCards, sanitizeLayout, sortSlotCards,
} from '../src/client/app/constants.ts'
import { cardRows, cardTitle, cellCount, cellDisplayLabel, metricIdsOf } from '../src/client/app/cards.ts'
import { addCell, addRow, isComplete, MAX_CELLS, MAX_ROWS, moveRow, removeRow, setCellLabel, setCellLayout, setCellMetric, totalCells, trimmedRows } from '../src/client/app/card-editor.ts'
import {
  availablePlatformId,
  buildPlatform,
  defaultParam,
  metadataSourceOf,
  newPlatformDraft,
  paramDraftOf,
  platformDraftOf,
  platformSaveRequest,
  secretRefForParam,
  secretRefForPattern,
  templateDraftOf,
} from '../src/client/app/platform.ts'
import { DEFAULT_COLOR_SCRIPT, DEFAULT_PARAM_SCRIPT, DEFAULT_VALUE_SCRIPT } from '../src/client/app/script-defaults.ts'

test('i18n resolves both dictionaries and falls back to the key', () => {
  assert.equal(makeT('zh')( 'cards'), '卡片')
  assert.equal(makeT('en-US')('cards'), 'Cards')
  assert.equal(makeT('zh')('missing-key'), 'missing-key')
  assert.ok(Object.keys(DICT.zh).length > 0)
})

test('unconfigured reasons and failed sources get actionable labels', () => {
  assert.equal(reasonLabel(makeT('en'), 'signed-out'), 'Sign in to read')
  assert.equal(reasonLabel(makeT('zh'), 'no-plan'), '无可用套餐')
  assert.equal(reasonLabel(makeT('en'), 'no-credentials'), 'Credentials not configured')
  assert.equal(reasonLabel(makeT('en'), 'no-window'), 'Window not in the plan')
  assert.equal(reasonLabel(makeT('en'), 'missing-key'), 'Key ID required')
  assert.equal(reasonLabel(makeT('en'), 'unknown-readout'), 'Readout is missing')
  assert.equal(reasonLabel(makeT('en'), undefined), 'Not configured')
  assert.equal(reasonLabel(makeT('en'), 'something-else'), 'Not configured')
  assert.equal(errorLabel(makeT('en'), 'ark-signature'), 'Check the AK/SK and Ark read permission')
  assert.equal(errorLabel(makeT('zh'), 'ark-access-denied'), '请检查 AK/SK 与方舟只读权限')
  assert.equal(errorLabel(makeT('en'), 'ark-rate-limited'), 'Ark rate limit; try again later')
  assert.equal(errorLabel(makeT('en'), 'http-error'), 'Unavailable')
  assert.equal(errorLabel(makeT('en'), undefined), 'Unavailable')
})

test('a new platform draft is just a label and parameters', () => {
  const draft = newPlatformDraft()
  assert.deepEqual(draft.params, [])
  const built = buildPlatform({
    ...draft,
    label: 'OpenRouter',
    params: [
      { ...defaultParam('text'), key: 'orgId', label: 'Org', value: 'acct' },
      { ...defaultParam('secret'), key: 'apiKey', ref: 'IC_OPENROUTER' },
    ],
  })
  assert.deepEqual(built, {
    id: draft.id,
    label: 'OpenRouter',
    params: [
      { key: 'orgId', label: 'Org', type: 'text', value: 'acct' },
      { key: 'apiKey', label: 'apiKey', type: 'secret', ref: 'IC_OPENROUTER' },
    ],
  })
})

test('new script fields start with usable function stubs', () => {
  assert.equal(defaultParam('script').script, DEFAULT_PARAM_SCRIPT)
  assert.match(DEFAULT_PARAM_SCRIPT, /^async function \(ctx\) \{\n  return "";\n\}$/)
  assert.equal(defaultParam('text').script, '')
  assert.match(DEFAULT_VALUE_SCRIPT, /^async function \(ctx, node\) \{\n  return "";\n\}$/)
  assert.match(DEFAULT_COLOR_SCRIPT, /^async function \(value, ctx, node\) \{\n  return null;\n\}$/)
})

test('a stored platform round-trips through parameter drafts', () => {
  const draft = platformDraftOf({
    id: 'openrouter',
    label: 'OpenRouter',
    params: [
      { key: 'region', label: 'Region', type: 'select', options: ['cn', 'us'], value: 'cn' },
      { key: 'apiKey', label: 'Key', type: 'secret', ref: 'IC_OPENROUTER_KEY' },
      { key: 'loc', label: 'Location', type: 'script', script: 'async function (ctx) { return await ctx.util.ipToLocation() }' },
    ],
  }, 'en')
  assert.equal(draft.label, 'OpenRouter')
  assert.deepEqual(draft.params.map(param => param.type), ['select', 'secret', 'script'])
  const built = buildPlatform(draft)
  assert.equal(built.params[0].options.length, 2, 'select options survive')
  assert.equal(built.params[1].ref, 'IC_OPENROUTER_KEY')
  assert.equal(built.params[2].script, 'async function (ctx) { return await ctx.util.ipToLocation() }')
  assert.equal(paramDraftOf(built.params[2]).script, 'async function (ctx) { return await ctx.util.ipToLocation() }')
})

test('a template draft carries its suggested platform and parameter values', () => {
  const draft = templateDraftOf({
    id: 'demo-template',
    label: 'Demo template',
    platform: {
      id: 'demo-platform',
      label: 'Demo platform',
      params: [
        { key: 'region', label: 'Region', type: 'select', options: ['cn', 'us'], value: 'cn' },
        { key: 'apiKey', label: 'Key', type: 'secret' },
        { key: 'loc', label: 'Location', type: 'script', script: 'async function (ctx) { return await ctx.util.getIp() }' },
      ],
    },
  })
  assert.equal(draft.id, 'demo-platform')
  assert.equal(draft.label, 'Demo platform')
  assert.deepEqual(draft.params.map(param => [param.key, param.type, param.value, param.ref]), [
    ['region', 'select', 'cn', ''],
    ['apiKey', 'secret', '', ''],
    ['loc', 'script', '', ''],
  ])
  assert.equal(draft.params[0].optionsText, 'cn, us')
  assert.equal(draft.params[2].script, 'async function (ctx) { return await ctx.util.getIp() }')
})

test('an available template id stays unchanged when free and takes the next suffix when occupied', () => {
  assert.equal(availablePlatformId('wttr', []), 'wttr')
  assert.equal(availablePlatformId('wttr', ['wttr']), 'wttr-2')
  assert.equal(availablePlatformId('wttr', new Set(['wttr', 'wttr-2'])), 'wttr-3')
  const long = 'a'.repeat(32)
  const next = availablePlatformId(long, [long, `${long.slice(0, 30)}-2`])
  assert.equal(next.length <= 32, true)
  assert.match(next, /^[a-z0-9][a-z0-9-]{0,31}$/)
  assert.notEqual(next, long)
  const template = {
    id: 'wttr',
    label: 'Weather',
    platform: { id: 'wttr', label: 'Weather', params: [{ key: 'city', label: 'City', type: 'text', value: '' }] },
  }
  assert.equal(templateDraftOf(template).id, 'wttr')
  assert.equal(templateDraftOf(template, ['system', 'dsh', 'wttr']).id, 'wttr-2')
})

test('platform save requests carry the template and locale only for template creation', () => {
  const template = { id: 'wttr' }
  const body = { id: 'wttr2', label: 'Weather', params: [] }
  assert.deepEqual(platformSaveRequest(null, body, template, 'zh-CN'), {
    endpoint: 'platform/define',
    payload: { platform: body, templateId: 'wttr', locale: 'zh-CN' },
    reloadSnapshot: true,
  })
  assert.deepEqual(platformSaveRequest(null, body, null, 'en'), {
    endpoint: 'platform/define',
    payload: { platform: body },
    reloadSnapshot: false,
  })
  assert.deepEqual(platformSaveRequest({ id: 'wttr', label: 'Weather' }, body, template, 'en'), {
    endpoint: 'platform/update',
    payload: { id: 'wttr', platform: body },
    reloadSnapshot: false,
  })
})

test('the source label names the platform and function', () => {
  const platforms = [{ id: 'openrouter', label: 'OpenRouter' }]
  assert.equal(metadataSourceOf({ platform: 'openrouter' }, platforms, 'en'), 'OpenRouter · Function')
  assert.equal(metadataSourceOf({ platform: 'openrouter' }, platforms, 'zh'), 'OpenRouter · 函数')
})

test('credential references stay shell identifiers', () => {
  assert.equal(secretRefForPattern('IC_{id}', 'ark-prod'), 'IC_ark_prod')
  assert.equal(secretRefForParam('ark-prod', 'secretAccessKey'), 'IC_ark_prod_SECRETACCESSKEY')
})

test('formatting helpers keep their existing output shape', () => {
  assert.equal(relative(makeT('en'), 1_000, 1_000 + 120_000), '2m ago')
  assert.equal(valueColor('danger', 'text'), 'var(--dsw-alias-state-error-primary)')
  assert.equal(valueColor('success', 'bar'), 'var(--dsw-alias-state-success-primary)')
  assert.equal(valueColor('#123456', 'badge'), '#123456')
  assert.equal(valueColor(undefined, 'bar'), 'var(--dsw-alias-brand-primary)')
  assert.equal(valueColor(undefined, 'gauge'), 'var(--dsw-alias-brand-primary)')
  assert.equal(valueColor('success', 'gauge'), 'var(--dsw-alias-state-success-primary)')
  assert.equal(valueColor(undefined, 'text'), undefined)
})

test('gauge sizes expose the four Arco sizes and default to small', () => {
  assert.deepEqual([...GAUGE_SIZES], ['mini', 'small', 'default', 'large'])
  assert.equal(DEFAULT_GAUGE_SIZE, 'small')
  assert.deepEqual(GAUGE_SIZE_PX, { mini: 16, small: 48, default: 64, large: 80 })
  assert.equal(gaugeSizeOf(undefined), 'small')
  assert.equal(gaugeSizeOf({}), 'small')
  for (const size of GAUGE_SIZES) {
    assert.equal(isGaugeSize(size), true)
    assert.equal(gaugeSizeOf({ type: 'gauge', size }), size)
  }
  assert.equal(isGaugeSize('huge'), false)
  assert.equal(gaugeSizeOf({ type: 'gauge', size: 'huge' }), 'small')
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

test('bar percentages are rounded for display and clamped to the valid range', () => {
  assert.equal(barPercentText(0.2), '20%')
  assert.equal(barPercentText(0.205), '20.5%')
  assert.equal(barPercentText(0), '0%')
  assert.equal(barPercentText(1), '100%')
  assert.equal(barPercentText(1.2), '100%')
  assert.equal(barPercentText(-0.2), '0%')
  assert.equal(barPercentText(undefined), '')
  assert.equal(barPercentText(Number.NaN), '')
})

test('card style maps custom colors into scoped variables', () => {
  assert.deepEqual(cardCustomStyle({}), {})
  assert.deepEqual(cardCustomStyle({ colors: { background: '', text: '' } }), {})
  const style = cardCustomStyle({ colors: { background: '#112233', text: '#aabbcc' } })
  assert.equal(style['--dsh-ip-card-bg'], '#112233')
  assert.equal(style['--dsh-ip-glow'], undefined, 'the glow variable is gone')
  assert.equal(style.color, '#aabbcc')
  assert.equal(style['--dsw-alias-brand-primary'], '#aabbcc')
  assert.equal(style['--dsw-alias-label-primary'], '#aabbcc', 'readouts follow the custom text colour')
  assert.match(style['--dsw-alias-label-secondary'], /^color-mix\(in srgb, #aabbcc 78%, transparent\)$/)
})

test('card size resolution keeps unit semantics and explicit priority', () => {
  const preset = PLACEMENT_PRESETS['shell.bottom']
  assert.equal(resolveCardBox({}, preset).width, undefined)
  assert.equal(resolveCardBox({ width: { unit: 'auto', value: 240 } }, preset).width, undefined)
  assert.equal(resolveCardBox({ width: { unit: 'px', value: 240 } }, preset).width, '240px')
  assert.equal(resolveCardBox({ width: { unit: '%', value: 100 } }, preset).width, '100%')
  assert.equal(resolveCardBox({ width: { unit: 'auto' }, height: { unit: 'auto' } }, preset).height, undefined)
  assert.equal(resolveCardBox({ height: { unit: 'px', value: 96 } }, preset).height, '96px')
  const both = resolveCardBox({ width: { unit: 'px', value: 320 }, height: { unit: 'px', value: 96 } }, preset)
  assert.equal(both.width, '320px')
  assert.equal(both.height, '96px')
  assert.deepEqual(ALIGN_X, { left: 'flex-start', center: 'center', right: 'flex-end' })
})

test('an explicit height survives on a single-cell card', () => {
  const card = { layout: 'inline', metrics: ['m1'], width: { unit: 'px', value: 320 }, height: { unit: 'px', value: 96 } }
  const box = resolveCardBox(card, PLACEMENT_PRESETS['shell.bottom'])
  assert.equal(box.width, '320px')
  assert.equal(box.height, '96px')
  assert.equal(box.explicitHeight, true)
})

test('grid previews scale down but never up', () => {
  assert.deepEqual(previewScale(240, 88, 480), { scale: 1, height: 88 })
  assert.deepEqual(previewScale(480, 96, 240), { scale: 0.5, height: 48 })
  assert.deepEqual(previewScale(240, 100, 120), { scale: 0.5, height: 50 })
  assert.deepEqual(previewScale(240, 88, 0), { scale: 1, height: 88 })
  assert.deepEqual(previewScale(0, 88, 120), { scale: 1, height: 88 })
  assert.deepEqual(previewScale(Number.NaN, 88, 120), { scale: 1, height: 88 })
})

test('anchor helpers migrate legacy zones and fall back when a slot is unavailable', () => {
  assert.deepEqual(cardAnchor({ zone: 'top-left' }), { kind: 'floating', zone: 'top-left' })
  assert.deepEqual(cardAnchor({ zone: 'composer-dock' }), { kind: 'slot', slot: 'conversation.composer.dock', order: 0, fallback: 'hide' })
  assert.deepEqual(cardAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', order: 2 } }), { kind: 'slot', slot: 'shell.bottom', order: 2 })
  assert.deepEqual(cardAnchor({ anchor: { kind: 'edge', edge: 'right', y: 120 }, zone: 'top-right' }), { kind: 'edge', edge: 'right', y: 120 })
  assert.deepEqual(effectiveAnchor({ anchor: { kind: 'edge', edge: 'bottom', x: 80 } }, {}), { kind: 'edge', edge: 'bottom', x: 80 })
  assert.deepEqual(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'float' }, zone: 'top-left' }, {}), { kind: 'floating', zone: 'top-left' })
  assert.equal(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'hide' } }, {}), undefined)
  assert.deepEqual(effectiveAnchor({ anchor: { kind: 'slot', slot: 'shell.bottom', fallback: 'bottom' } }, {}), { kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide' })
  const sorted = sortSlotCards([
    { id: 'b', anchor: { kind: 'slot', slot: 'shell.bottom', order: 2 } },
    { id: 'a', anchor: { kind: 'slot', slot: 'shell.bottom', order: 1 } },
  ])
  assert.deepEqual(sorted.map(card => card.id), ['a', 'b'])
})

test('layout sanitization drops missing and duplicate cards', () => {
  const first = { id: 'a' }
  const second = { id: 'b' }
  const layout = { version: 2, revision: 1, zones: {}, cards: [first, null, undefined, second, { ...first }] }
  const sanitized = sanitizeLayout(layout)
  assert.deepEqual(sanitized.cards.map(card => card.id), ['a', 'b'])
  assert.notEqual(sanitized, layout)
  assert.notEqual(sanitized.cards, layout.cards)
  assert.deepEqual(sanitizeCards(undefined), [])
  const valid = { ...layout, cards: [first, second] }
  assert.equal(sanitizeLayout(valid), valid)
})

test('zone reordering leaves the list untouched when the dragged card is missing', () => {
  const cards = [
    { id: 'a', anchor: { kind: 'floating', zone: 'top-left' } },
    { id: 'b', anchor: { kind: 'floating', zone: 'top-left' } },
    { id: 'c', anchor: { kind: 'floating', zone: 'top-right' } },
  ]
  const zoneOf = card => card.anchor?.zone
  const reordered = reorderZoneCards(cards, 'top-left', zoneOf, 'b', 0)
  assert.deepEqual(reordered.map(card => card.id), ['b', 'a', 'c'])
  const missing = reorderZoneCards(cards, 'top-left', zoneOf, 'missing', 0)
  assert.equal(missing, cards)
  assert.ok(missing.every(Boolean))
})

test('status labels translate every state in both languages', () => {
  assert.equal(statusLabel(makeT('zh'), 'ok'), '正常')
  assert.equal(statusLabel(makeT('zh'), 'unconfigured'), '未配置')
  assert.equal(statusLabel(makeT('zh'), 'error'), '取数失败')
  assert.equal(statusLabel(makeT('zh'), undefined), '未取数')
  assert.equal(statusLabel(makeT('en'), 'ok'), 'OK')
  assert.equal(statusLabel(makeT('en'), 'unconfigured'), 'Not configured')
  assert.equal(statusLabel(makeT('en'), 'error'), 'Fetch failed')
  assert.equal(statusLabel(makeT('en'), 'idle'), 'Not fetched')
  assert.equal(statusLabel(makeT('zh'), 'unknown-state'), '未取数')
  assert.equal(statusTone('ok'), 'ok')
  assert.equal(statusTone('unconfigured'), 'warn')
  assert.equal(statusTone('error'), 'error')
  assert.equal(statusTone(undefined), 'idle')
})

test('the page summary counts metadata, cards and items needing attention', () => {
  const defs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const definitions = { defs }
  const layout = { cards: [{ id: 'c1' }, { id: 'c2' }] }
  assert.deepEqual(summarize(definitions, { metrics: [] }, { cards: [] }), { metrics: 3, cards: 0, attention: 0, builtin: 0, builtinAttention: 0 })
  assert.deepEqual(
    summarize(definitions, { metrics: [{ id: 'a', status: 'ok' }, { id: 'b', status: 'ok' }] }, layout),
    { metrics: 3, cards: 2, attention: 0, builtin: 0, builtinAttention: 0 },
  )
  assert.deepEqual(
    summarize(definitions, { metrics: [{ id: 'a', status: 'ok' }, { id: 'b', status: 'error' }, { id: 'c', status: 'unconfigured' }] }, layout),
    { metrics: 3, cards: 2, attention: 2, builtin: 0, builtinAttention: 0 },
  )
})

test('the page summary excludes built-in metadata but reports their failures', () => {
  const definitions = {
    defs: [
      { id: 'mine' },
      { id: 'sys-clock', locked: true },
      { id: 'sys-ip', locked: true },
    ],
  }
  const snapshot = {
    metrics: [
      { id: 'mine', status: 'ok' },
      { id: 'sys-clock', status: 'ok' },
      { id: 'sys-ip', status: 'error' },
    ],
  }
  assert.deepEqual(summarize(definitions, snapshot, { cards: [{ id: 'c1' }] }), {
    metrics: 1,
    cards: 1,
    attention: 0,
    builtin: 2,
    builtinAttention: 1,
  })
})

test('the attention filter keeps only failing and unconfigured metadata', () => {
  const defs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(attentionDefs(defs, { metrics: [{ id: 'a', status: 'ok' }] }),
    [], 'nothing to show when everything is healthy')
  assert.deepEqual(
    attentionDefs(defs, { metrics: [{ id: 'a', status: 'unconfigured' }, { id: 'b', status: 'ok' }, { id: 'c', status: 'error' }] }).map(def => def.id),
    ['a', 'c'],
  )
  assert.deepEqual(attentionDefs([], { metrics: [] }), [], 'empty library yields an empty filter result')
})

test('row activation keys match a click', () => {
  assert.equal(isRowActivation('Enter'), true)
  assert.equal(isRowActivation(' '), true)
  assert.equal(isRowActivation('a'), false)
  assert.equal(isRowActivation(undefined), false)
})

test('legacy cards map to rows losslessly', () => {
  assert.deepEqual(cardRows({ layout: 'rows', metrics: ['a', 'b'] }), [{ cells: [{ metric: 'a' }] }, { cells: [{ metric: 'b' }] }])
  assert.deepEqual(cardRows({ layout: 'inline', metrics: ['a', 'b'] }), [{ cells: [{ metric: 'a' }, { metric: 'b' }] }])
  assert.deepEqual(cardRows({ rows: [{ cells: [{ metric: 'a' }, { metric: 'b' }] }] }), [{ cells: [{ metric: 'a' }, { metric: 'b' }] }])
  assert.deepEqual(cardRows({}), [])
  assert.equal(cellCount({ layout: 'inline', metrics: ['a', 'b'] }), 2)
  assert.deepEqual(metricIdsOf({ rows: [{ cells: [{ metric: 'a' }, { metric: 'a' }] }] }), ['a', 'a'])
})

test('cells keep their content layout only when it is a known value', () => {
  assert.deepEqual(
    cardRows({ rows: [{ cells: [{ metric: 'a', contentLayout: 'stacked' }, { metric: 'b', contentLayout: 'inline' }] }] }),
    [{ cells: [{ metric: 'a', contentLayout: 'stacked' }, { metric: 'b', contentLayout: 'inline' }] }],
  )
  assert.deepEqual(
    cardRows({ rows: [{ cells: [{ metric: 'a', contentLayout: 'diagonal' }] }] }),
    [{ cells: [{ metric: 'a' }] }],
    'an unknown layout falls back to the left/right default',
  )
})

test('a cell display label is optional, trimmed and ignores blank or non-string values', () => {
  assert.equal(cellDisplayLabel({ label: '  温度  ' }), '温度')
  assert.equal(cellDisplayLabel({ label: '   ' }), undefined)
  assert.equal(cellDisplayLabel({ label: 42 }), undefined)
  assert.equal(cellDisplayLabel({}), undefined)
  assert.deepEqual(
    cardRows({
      rows: [{
        cells: [
          { metric: 'a', label: '  温度  ' },
          { metric: 'b', label: '   ' },
          { metric: 'c', label: 42 },
          { metric: 'd' },
        ],
      }],
    }),
    [{
      cells: [
        { metric: 'a', label: '温度' },
        { metric: 'b' },
        { metric: 'c' },
        { metric: 'd' },
      ],
    }],
  )
})

test('the cell editor stores a label while typing and trims it only on save', () => {
  const typed = setCellLabel([{ cells: [{ metric: 'a' }] }], 0, 0, '  温度  ')
  assert.equal(typed[0].cells[0].label, '  温度  ', 'the input keeps the raw value')
  assert.deepEqual(trimmedRows(typed), [{ cells: [{ metric: 'a', label: '温度' }] }])
  const stacked = setCellLayout(typed, 0, 0, 'stacked')
  assert.deepEqual(
    trimmedRows(setCellLabel(stacked, 0, 0, '   ')),
    [{ cells: [{ metric: 'a', contentLayout: 'stacked' }] }],
    'a blank label clears the field but keeps the layout',
  )
  assert.deepEqual(trimmedRows(setCellLabel(typed, 0, 0, '')), [{ cells: [{ metric: 'a' }] }])
  assert.deepEqual(
    trimmedRows(setCellMetric(typed, 0, 0, 'b')),
    [{ cells: [{ metric: 'b', label: '温度' }] }],
    'changing metadata keeps an entered display label',
  )
})

test('a card title is the trimmed label, empty when missing or blank', () => {
  assert.equal(cardTitle({ label: '余额' }), '余额')
  assert.equal(cardTitle({ label: '  余额  ' }), '余额')
  assert.equal(cardTitle({ label: '' }), null)
  assert.equal(cardTitle({ label: '   ' }), null)
  assert.equal(cardTitle({ label: null }), null)
  assert.equal(cardTitle({}), null)
  assert.equal(cardTitle(null), null)
  assert.equal(cardTitle({ label: 42 }), null)
})

test('the row editor knows its limits and completeness', () => {
  let rows = setCellMetric([{ cells: [{ metric: undefined }] }], 0, 0, 'a')
  assert.equal(isComplete(rows), true)
  assert.equal(totalCells(rows), 1)
  rows = addCell(rows, 0)
  assert.equal(rows[0].cells.length, 2)
  assert.equal(isComplete(rows), false, 'a new cell starts empty')
  rows = setCellMetric(rows, 0, 1, 'b')
  assert.equal(isComplete(rows), true)
  assert.deepEqual(trimmedRows(rows), [{ cells: [{ metric: 'a' }, { metric: 'b' }] }])

  const stacked = setCellLayout([{ cells: [{ metric: 'a' }] }], 0, 0, 'stacked')
  assert.deepEqual(trimmedRows(stacked), [{ cells: [{ metric: 'a', contentLayout: 'stacked' }] }])
  assert.deepEqual(setCellLayout(stacked, 0, 0, 'inline'), [{ cells: [{ metric: 'a' }] }], 'inline clears the field')
  assert.deepEqual(trimmedRows(setCellMetric(stacked, 0, 0, 'b')), [{ cells: [{ metric: 'b', contentLayout: 'stacked' }] }], 'changing metadata keeps the layout')

  let four = [{ cells: [{ metric: 'a' }] }]
  for (let index = 0; index < 3; index += 1) four = addCell(four, 0)
  assert.equal(four[0].cells.length, 4)
  assert.equal(addCell(four, 0)[0].cells.length, 4, 'a row stops at four cells')

  const eight = [{ cells: Array.from({ length: MAX_CELLS }, () => ({ metric: 'a' })) }]
  assert.equal(addCell(eight, 0)[0].cells.length, MAX_CELLS, 'the card stops at eight cells')
  assert.equal(isComplete(eight), false, 'a row over the cell limit is incomplete')

  let many = [{ cells: [{ metric: 'a' }] }]
  while (many.length < MAX_ROWS) many = addRow(many)
  assert.equal(many.length, MAX_ROWS)
  assert.equal(addRow(many).length, MAX_ROWS)
  assert.equal(removeRow(many, 0).length, MAX_ROWS - 1)
  assert.equal(moveRow(many, 0, 1)[1].cells.length, 1)
  assert.equal(moveRow(many, 0, 1)[0].cells.length, 1)
})

test('settings dirtiness compares the draft with the stored policy', () => {
  const settings = { timeoutMs: 8000, allowHttp: false }
  assert.equal(settingsDirty(settings, { timeoutMs: 8000, allowHttp: false }), false)
  assert.equal(settingsDirty(settings, { timeoutMs: 9000, allowHttp: false }), true)
  assert.equal(settingsDirty(settings, { timeoutMs: 8000, allowHttp: true }), true)
  assert.equal(settingsDirty(settings, { timeoutMs: 8000, allowHttp: false, refreshMinIntervalMs: 10 }), false, 'the retired global interval is ignored')
})

test('the client refresh delay is clamped to five through sixty seconds', () => {
  assert.equal(nextRefreshDelay(undefined, 1000), 30_000)
  assert.equal(nextRefreshDelay(Number.NaN, 1000), 30_000)
  assert.equal(nextRefreshDelay(1000, 1000), 5_000)
  assert.equal(nextRefreshDelay(1000 + 5_000, 1000), 5_000)
  assert.equal(nextRefreshDelay(1000 + 20_000, 1000), 20_000)
  assert.equal(nextRefreshDelay(1000 + 600_000, 1000), 60_000)
})

test('insertion honours the container axis and ignores the dragged card', () => {
  const column = [
    { id: 'a', rect: { left: 0, top: 0, width: 200, height: 40 } },
    { id: 'b', rect: { left: 0, top: 48, width: 200, height: 60 } },
    { id: 'c', rect: { left: 0, top: 116, width: 200, height: 30 } },
  ]
  assert.equal(insertionIndex(column, { x: 10, y: 10 }, 'column', 'c'), 0)
  assert.equal(insertionIndex(column, { x: 10, y: 70 }, 'column', 'c'), 1)
  assert.equal(insertionIndex(column, { x: 10, y: 400 }, 'column', 'c'), 2, 'clamped to the remaining list')
  assert.equal(insertionIndex(column, { x: 900, y: 10 }, 'column', 'c'), 0, 'a column ignores x')

  const row = [
    { id: 'a', rect: { left: 0, top: 0, width: 80, height: 28 } },
    { id: 'b', rect: { left: 88, top: 0, width: 120, height: 28 } },
  ]
  assert.equal(insertionIndex(row, { x: 10, y: 900 }, 'row', 'b'), 0)
  assert.equal(insertionIndex(row, { x: 200, y: 900 }, 'row', 'b'), 1, 'a row ignores y')
  assert.equal(insertionIndex(row, { x: 500, y: 0 }, 'row', 'b'), 1)
  assert.equal(insertionIndex(row, { x: -50, y: 0 }, 'row', 'b'), 0)
  assert.equal(insertionIndex([], { x: 0, y: 0 }, 'row', 'a'), 0, 'an empty strip yields the only slot')
  assert.equal(SORT_BUFFER, 24)
})

test('the card menu vocabulary is edit, remove and a spoken sort position', () => {
  assert.equal(DICT.zh.edit, '编辑')
  assert.equal(DICT.en.edit, 'Edit')
  assert.equal(makeT('zh')('sortedTo'), '已移至位置')
  assert.equal(makeT('en')('sortedTo'), 'Moved to position')
  assert.equal('moveUp' in DICT.zh, false, 'the up entry is gone')
  assert.equal('moveDown' in DICT.en, false, 'the down entry is gone')
})
