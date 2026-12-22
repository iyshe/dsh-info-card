import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { transformSync } from 'esbuild'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react') {
      return { url: new URL('./react-stub.mjs', import.meta.url).href, shortCircuit: true }
    }
    if (specifier === 'react/jsx-runtime') {
      return { url: new URL('./jsx-runtime-stub.mjs', import.meta.url).href, shortCircuit: true }
    }
    if (specifier === 'react-dom') {
      return { url: new URL('./react-dom-stub.mjs', import.meta.url).href, shortCircuit: true }
    }
    if (/^@arco-design\/web-react(\/|$)/.test(specifier)) {
      const base = new URL('./arco-stub.mjs', import.meta.url).href
      const match = specifier.match(/^@arco-design\/web-react\/es\/([^/]+)(?:\/|$)/)
      if (match === null || match[1].startsWith('_') || specifier.includes('/style/')) {
        return { url: `${base}?empty=${encodeURIComponent(specifier)}`, shortCircuit: true }
      }
      return { url: `${base}?component=${match[1]}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    const parsed = new URL(url)
    if (parsed.pathname.endsWith('/arco-stub.mjs') && parsed.searchParams.has('empty')) {
      return { format: 'module', source: 'export default {}', shortCircuit: true }
    }
    if (parsed.pathname.endsWith('/arco-stub.mjs') && parsed.searchParams.has('component')) {
      const name = parsed.searchParams.get('component')
      return {
        format: 'module',
        source: `import * as stub from './arco-stub.mjs'\nexport default stub[${JSON.stringify(name)}]`,
        shortCircuit: true,
      }
    }
    if (url.endsWith('.module.css')) {
      return {
        format: 'module',
        source: 'export default new Proxy({}, { get: (_target, key) => String(key) })',
        shortCircuit: true,
      }
    }
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export default ""', shortCircuit: true }
    }
    if (url.endsWith('.tsx') || url.endsWith('.ts')) {
      const source = readFileSync(new URL(url), 'utf8')
      const result = transformSync(source, {
        loader: url.endsWith('.tsx') ? 'tsx' : 'ts',
        format: 'esm',
        target: 'node22',
        jsx: 'automatic',
        sourcemap: false,
      })
      return { format: 'module', source: result.code, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

const { makeT } = await import('../src/client/app/i18n.ts')
const { MetricValue, MetricCell, CellRow } = await import('../src/client/components/Metric/index.tsx')
const { ArcoProvider } = await import('../src/client/ui/arco.tsx')
const { CardView, CardMenu, CardRefreshButton } = await import('../src/client/components/CardView/index.tsx')
const { CardModal, IconButton } = await import('../src/client/components/CardModal/index.tsx')
const { MetaModal } = await import('../src/client/components/MetaModal/index.tsx')
const { PlatformModal, TemplateSummary, savePlatform } = await import('../src/client/components/PlatformModal/index.tsx')
const { ScriptEditor } = await import('../src/client/components/ScriptEditor/index.tsx')
const { MetadataSelect } = await import('../src/client/components/MetadataSelect/index.tsx')
const { DIALOG_CLASS, DialogSection, FieldGrid, Field, DialogFooter } = await import('../src/client/components/DialogSection/index.tsx')
const { CardPreview } = await import('../src/client/components/CardPreview/index.tsx')
const { Stack } = await import('../src/client/components/Stack/index.tsx')
const { SlotStrip, SlotEntry } = await import('../src/client/components/SlotStrip/index.tsx')
const { CardPopover } = await import('../src/client/components/CardPopover/index.tsx')
const { CardTitle } = await import('../src/client/components/CardTitle/index.tsx')
const { InfoPanel, CardEditorHost, EdgeDockCard } = await import('../src/client/components/InfoPanel/index.tsx')
const { DockEntry } = await import('../src/client/components/DockEntry/index.tsx')
const { MetricsPage, BuiltinGroup } = await import('../src/client/pages/MetricsPage/index.tsx')
const { CardsPage } = await import('../src/client/pages/CardsPage/index.tsx')
const { PlatformsPage } = await import('../src/client/pages/PlatformsPage/index.tsx')
const { SettingsPage } = await import('../src/client/pages/SettingsPage/index.tsx')
const { BuilderSection, DismissibleError } = await import('../src/client/pages/BuilderPage/index.tsx')
const { PanelPage } = await import('../src/client/pages/PanelPage/index.tsx')
const { CardTile } = await import('../src/client/pages/CardsPage/index.tsx')
const { SegmentedTabs, RowMenu, StateDot, nextTabKey } = await import('../src/client/components/PageParts/index.tsx')
const { PLACEMENT_PRESETS, resolveCardBox } = await import('../src/client/app/placement-presets.ts')
const { DEFAULT_COLOR_SCRIPT, DEFAULT_VALUE_SCRIPT } = await import('../src/client/app/script-defaults.ts')
const { DOCK_INSET, EDGE_ZONE } = await import('../src/client/app/docking.ts')
const { Alert, Button, ColorPicker, Dropdown, Empty, Form, Grid, Input, InputNumber, List, Select, Skeleton, Space, Switch, Tabs, Typography } = await import('./arco-stub.mjs')

/** Walk the stub element tree: element types, their children and their prop children. */
function walk(node, visit) {
  if (node === null || node === undefined || typeof node === 'string') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (typeof node !== 'object') return
  if (node.type !== undefined) visit(node)
  for (const child of node.children ?? []) walk(child, visit)
  if (node.type !== undefined) walk(node.props?.children, visit)
}

/** All text nodes under a stub element tree (children live in props.children). */
function texts(node, out = []) {
  if (typeof node === 'string') out.push(node)
  else if (typeof node === 'number') out.push(String(node))
  else if (Array.isArray(node)) for (const child of node) texts(child, out)
  else if (node !== null && typeof node === 'object') {
    for (const key of ['description', 'content', 'label', 'extra']) {
      const value = node.props?.[key]
      if (typeof value === 'string' || typeof value === 'number') out.push(String(value))
    }
    texts(node.props?.children, out)
  }
  return out
}

function collect(tree, predicate) {
  const found = []
  walk(tree, element => {
    if (predicate(element)) found.push(element)
  })
  return found
}

/** Expand the plain dialog-layout helpers so their labels and hints become inspectable nodes. */
const LAYOUT = new Set([DialogSection, FieldGrid, Field, DialogFooter, CellRow, MetricCell, CardTitle, BuiltinGroup, MetadataSelect, EdgeDockCard])
function expandLayout(node, depth = 0) {
  if (node === null || node === undefined || typeof node === 'string' || typeof node === 'number') return node
  if (Array.isArray(node)) return node.map(child => expandLayout(child, depth))
  if (typeof node !== 'object') return node
  if (depth < 10 && LAYOUT.has(node.type)) return expandLayout(node.type(node.props), depth + 1)
  const props = { ...node.props }
  if (props.children !== undefined) props.children = expandLayout(props.children, depth)
  return { ...node, props }
}

const t = makeT('en')
const now = Date.now()

globalThis.window = {
  innerWidth: 1024,
  innerHeight: 768,
  open() {},
  addEventListener() {},
  removeEventListener() {},
}
test.after(() => { delete globalThis.window })
const metric = {
  id: 'm1', label: 'Metric', status: 'ok', value: '42',
  display: { type: 'text' }, fetchedAt: now,
}
const card = {
  id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'm1' }] }], label: 'Card',
  width: { unit: 'auto', value: 240 }, align: { horizontal: 'left', vertical: 'top' },
  colors: { background: '#112233', text: '#ffffff' }, hidden: false,
  anchor: { kind: 'floating', zone: 'top-right' },
}
const definitions = {
  defs: [{
    id: 'm1', label: 'Metric', platform: 'dsh',
    script: 'async function (ctx) { const result = await ctx.integration.dsh.balance(true); return ctx.util.format.currency(result.value, "¥") }',
    display: { type: 'text' },
  }],
  platforms: [{ id: 'dsh', label: 'DeepSeek Harness', status: 'ready', builtin: true, params: [] }],
  functions: [{
    id: 'dshBalance', kind: 'host', label: 'Account balance', volatile: false,
    path: 'ctx.integration.dsh.balance',
    inputs: [{ name: 'includeBonus', label: 'Bonus', type: 'boolean', default: true }],
    output: { type: 'record', fields: [{ name: 'value', type: 'number' }] },
  }],
  signers: [{ id: 'volc-v4', label: 'Volcengine V4', roles: ['ak', 'sk'] }],
  settings: { timeoutMs: 8000, allowHttp: false },
  secretRefs: [],
  dataDir: { path: '/tmp/info-card', source: 'test' },
  corrupt: { metrics: null, layout: null },
  templates: [{
    id: 'demo-template',
    label: 'Demo template',
    description: 'Creates a demo platform',
    platform: {
      id: 'demo-platform',
      label: 'Demo platform',
      params: [
        { key: 'region', label: 'Region', type: 'select', options: ['cn'], value: 'cn' },
        { key: 'apiKey', label: 'Key', type: 'secret' },
      ],
    },
    defs: [
      { id: 'demo-a', label: 'First item' },
      { id: 'demo-b', label: 'Second item' },
    ],
  }],
}
const layout = { version: 1, revision: 1, zones: { 'top-right': { offsetX: 16, offsetY: 16 } }, cards: [card] }
const snapshot = { metrics: [metric], sources: [], revision: 1, generatedAt: now }
const state = {
  snapshot, layout, definitions, revision: 1, banner: null, announcement: '', dragging: null,
  ready: true, tab: 'metrics', slotLive: { 'shell.bottom': true, 'conversation.input.dock': true, 'conversation.composer.dock': true, 'sidebar.footer.action': true }, drag: null,
}
const store = {
  getSnapshot: () => state,
  subscribe: () => () => {},
  call: async () => ({}),
  loadDefinitions: async () => definitions,
  loadLayout: async () => {},
  loadSnapshot: async () => snapshot,
  mutateLayout: () => {},
  start: () => () => {},
  announce: () => {},
  setSlotLive: () => {},
  beginDrag: () => {},
  refresh: () => {},
  shouldIgnoreClick: () => false,
  locale: () => 'en',
  navigation: {},
}
const ctx = { get: () => null, locale: { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {} } }
const noop = () => {}

test('every page function executes its render body without throwing', () => {
  const pages = [
    BuilderSection({ ctx, store }),
    PanelPage({ ctx, store }),
    PlatformsPage({ ctx, store, definitions, state, t, active: 'zh', intent: null, onIntentHandled: noop, onError: noop }),
    MetricsPage({ ctx, store, definitions, state, active: 'zh', t, intent: null, onIntentHandled: noop, error: null, onError: noop }),
    CardsPage({ store, definitions, state, t, intent: null, onIntentHandled: noop, onNavigate: noop }),
    SettingsPage({ store, definitions, state, t, setFormError: noop }),
  ]
  for (const tree of pages) assert.equal(typeof tree, 'object')
})

test('every card runtime component executes without throwing', () => {
  const trees = [
    MetricValue({ metric, inline: false, t, now, card }),
    MetricCell({ metric, multi: false, prefix: 'Metric', t, now, card }),
    CellRow({ cells: [{ metric: 'm1' }], metrics: [metric], card, t, now, rowIndex: 0 }),
    CardView({
      card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
      onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
    }),
    Stack({ zone: 'top-right', cards: [card], layout, store, t, now, onOpen: noop }),
    SlotStrip({ slot: 'shell.bottom', cards: [card], layout, store, t, now, wide: true, onOpen: noop }),
    SlotEntry({ ctx, store, slot: 'shell.bottom', wide: true }),
    CardPopover({
      card, metrics: [metric], anchor: { left: 0, top: 0, right: 100, bottom: 50 },
      store, t, now, onClose: noop, onEdit: noop,
    }),
    InfoPanel({ ctx, store }),
    DockEntry({ ctx, store }),
  ]
  for (const tree of trees) assert.equal(typeof tree, 'object')
})

test('metric renderers cover every status and display form', () => {
  const variants = [
    { ...metric, status: 'loading' },
    { ...metric, status: 'unconfigured', reason: 'signed-out' },
    { ...metric, status: 'error', error: { message: 'boom' } },
    { ...metric, display: { type: 'bar' }, value: 0.62 },
    { ...metric, display: { type: 'gauge' }, value: 0.62 },
    { ...metric, display: { type: 'gauge', size: 'mini' }, value: 0.62 },
    { ...metric, display: { type: 'badge' }, value: '90%' },
    { ...metric, display: { type: 'switch' }, value: true },
    { ...metric, display: { type: 'unknown' } },
    { ...metric, live: 'time' },
  ]
  for (const variant of variants) {
    assert.equal(typeof MetricValue({ metric: variant, inline: false, t, now, card }), 'object')
  }
})

test('bar display uses Arco Progress with the semantic color and a percentage readout', () => {
  const bar = MetricValue({
    metric: {
      ...metric,
      display: { type: 'bar' },
      value: 0.9,
      color: 'danger',
    },
    inline: false, t, now, card,
  })
  const progress = collect(bar, element => element.props?.showText === false && element.props?.percent !== undefined)[0]
  assert.ok(progress, 'the bar is rendered by a Progress component')
  assert.equal(progress.props.percent, 90)
  assert.equal(progress.props.strokeWidth, 4)
  assert.equal(progress.props.color, 'var(--dsw-alias-state-error-primary)')
  assert.equal(progress.props.trailColor, 'var(--dsw-alias-border-l2)')
  assert.equal(progress.props.className, 'bar')
  assert.equal(texts(bar).join(''), '90%', 'the bar shows its percentage beside the progress track')
  assert.equal(collect(bar, element => element.props?.className === 'barText')[0].props.style.color, 'var(--dsw-alias-state-error-primary)')
  assert.equal(collect(bar, element => element.props?.role === 'progressbar').length, 0, 'the hand-written progressbar span is gone')

  const clamped = MetricValue({
    metric: { ...metric, display: { type: 'bar' }, value: 1.5 },
    inline: false, t, now, card,
  })
  const clampedProgress = collect(clamped, element => element.props?.showText === false && element.props?.percent !== undefined)[0]
  assert.equal(clampedProgress.props.percent, 100)
  assert.equal(texts(clamped).join(''), '100%')
})

test('a bar readout lets the progress bar take the remaining cell width', () => {
  const bar = MetricValue({
    metric: { ...metric, display: { type: 'bar' }, value: 0.62 },
    inline: false, t, now, card,
  })
  const readout = collect(bar, element => element.props?.['data-bar-readout'] !== undefined)[0]
  assert.ok(readout, 'the bar readout carries the flex-layout marker')
  const progress = collect(bar, element => element.props?.showText === false && element.props?.percent !== undefined)[0]
  assert.equal(progress.props.className, 'bar')
  assert.equal(texts(bar).join(''), '62%')
})

test('gauge display uses Arco circle progress at its selected size and keeps its layout marker', () => {
  const gauge = MetricValue({
    metric: { ...metric, display: { type: 'gauge' }, value: 0.62, color: 'danger' },
    inline: false, t, now, card,
  })
  const progress = collect(gauge, element => element.props?.type === 'circle' && element.props?.percent !== undefined)[0]
  assert.ok(progress, 'the gauge is rendered by a circle Progress component')
  assert.equal(progress.props.percent, 62)
  assert.equal(progress.props.size, 'small', 'a gauge without an explicit size defaults to small')
  assert.equal(progress.props.width, undefined, 'the circle diameter comes from the Arco size')
  assert.equal(progress.props.strokeWidth, 4)
  assert.equal(progress.props.showText, true)
  assert.equal(progress.props.formatText(62), '62%')
  assert.equal(progress.props.color, 'var(--dsw-alias-state-error-primary)')
  assert.equal(progress.props.trailColor, 'var(--dsw-alias-border-l2)')
  assert.equal(progress.props.className, 'gauge')
  assert.equal(collect(gauge, element => element.type === ArcoProvider).length, 1, 'the gauge scopes its mini-size tooltip through the shared Arco provider')
  const readout = collect(gauge, element => element.props?.['data-gauge-readout'] !== undefined)
  assert.equal(readout.length, 1, 'the gauge readout carries the layout marker')
  assert.equal(readout[0].props['data-gauge-size'], 'small')
  assert.equal(readout[0].props.style['--dsh-ip-gauge-size'], '48px')
  assert.equal(collect(gauge, element => element.props?.['data-bar-readout'] !== undefined).length, 0)
  assert.equal(collect(gauge, element => element.props?.className === 'barText').length, 0)
  assert.equal(texts(gauge).join(''), '', 'the percentage belongs to the circle component, not an extra text node')

  const defaultGauge = MetricValue({
    metric: { ...metric, display: { type: 'gauge' }, value: 0.5 },
    inline: false, t, now, card,
  })
  const defaultProgress = collect(defaultGauge, element => element.props?.type === 'circle' && element.props?.percent !== undefined)[0]
  assert.equal(defaultProgress.props.color, 'var(--dsw-alias-brand-primary)')

  const clamped = MetricValue({
    metric: { ...metric, display: { type: 'gauge' }, value: 1.5 },
    inline: false, t, now, card,
  })
  const clampedProgress = collect(clamped, element => element.props?.type === 'circle' && element.props?.percent !== undefined)[0]
  assert.equal(clampedProgress.props.percent, 100)
  assert.equal(clampedProgress.props.formatText(100), '100%')

  const rounded = MetricValue({
    metric: { ...metric, display: { type: 'gauge' }, value: 0.205 },
    inline: false, t, now, card,
  })
  const roundedProgress = collect(rounded, element => element.props?.type === 'circle' && element.props?.percent !== undefined)[0]
  assert.equal(roundedProgress.props.formatText(20.5), '20.5%')
})

test('gauge size uses mini, small, default and large from the metric display', () => {
  const sizes = { mini: 16, small: 48, default: 64, large: 80 }
  for (const [size, pixels] of Object.entries(sizes)) {
    const gauge = MetricValue({
      metric: { ...metric, display: { type: 'gauge', size }, value: 0.62 },
      inline: false, t, now, card,
    })
    const progress = collect(gauge, element => element.props?.type === 'circle' && element.props?.percent !== undefined)[0]
    assert.equal(progress.props.size, size)
    assert.equal(progress.props.width, undefined, 'no custom width overrides the Arco size')
    assert.equal(progress.props.showText, true)
    assert.equal(progress.props.formatText(62), '62%')
    assert.equal(progress.props.className, 'gauge')
    assert.equal(collect(gauge, element => element.type === ArcoProvider).length, 1)
    const readout = collect(gauge, element => element.props?.['data-gauge-readout'] !== undefined)[0]
    assert.equal(readout.props['data-gauge-size'], size)
    assert.equal(readout.props.style['--dsh-ip-gauge-size'], `${pixels}px`)
    assert.equal(texts(gauge).join(''), '', 'mini size relies on the Arco tooltip; other sizes use the center text')
  }
})

test('gauges show a size-matched unavailable placeholder when loading, failed or stale', () => {
  const sizes = { mini: 16, small: 48, default: 64, large: 80 }
  for (const [size, pixels] of Object.entries(sizes)) {
    const variants = [
      { ...metric, display: { type: 'gauge', size }, value: 0.62, status: 'loading' },
      { ...metric, display: { type: 'gauge', size }, value: 0.62, status: 'unconfigured', reason: 'signed-out' },
      { ...metric, display: { type: 'gauge', size }, value: 0.62, status: 'error', error: { code: 'script-timeout', message: 'timeout' } },
      { ...metric, display: { type: 'gauge', size }, value: 0.62, stale: true, error: { code: 'script-timeout', message: 'timeout' } },
    ]
    for (const variant of variants) {
      const tree = MetricValue({ metric: variant, inline: false, t, now, card })
      assert.equal(collect(tree, element => element.props?.type === 'circle' && element.props?.percent !== undefined).length, 0, 'no ring is shown for an unavailable gauge')
      const readout = collect(tree, element => element.props?.['data-gauge-readout'] !== undefined)[0]
      assert.ok(readout, 'the unavailable gauge keeps the gauge readout marker')
      assert.equal(readout.props['data-gauge-size'], size)
      assert.equal(readout.props.style['--dsh-ip-gauge-size'], `${pixels}px`)
      assert.equal(collect(tree, element => element.props?.className === 'gaugeState').length, 1, 'the unavailable gauge uses the size-matched placeholder class')
      assert.doesNotMatch(texts(tree).join(' '), /62%/, 'the old percentage is not displayed')
    }
    const stale = MetricValue({
      metric: { ...metric, display: { type: 'gauge', size }, value: 0.62, stale: true, error: { code: 'script-timeout', message: 'timeout' } },
      inline: false, t, now, card,
    })
    assert.match(texts(stale).join(' '), /Unavailable/)
  }
})

test('the card popover shows gauge values and treats a stale gauge as unavailable', () => {
  const popover = current => CardPopover({
    card, metrics: [current], anchor: { left: 0, top: 0, right: 100, bottom: 50 },
    store, t, now, onClose: noop, onEdit: noop,
  })
  assert.match(texts(popover({ ...metric, display: { type: 'gauge' }, value: 0.62 })).join(' '), /62%/)
  const stale = popover({ ...metric, display: { type: 'gauge' }, value: 0.62, stale: true, error: { code: 'script-timeout', message: 'timeout' } })
  assert.doesNotMatch(texts(stale).join(' '), /62%/)
  assert.match(texts(stale).join(' '), /Unavailable/)
  assert.match(texts(popover({ ...metric, display: { type: 'gauge', size: 'mini' }, value: 0.62 })).join(' '), /62%/)
  const staleMini = popover({ ...metric, display: { type: 'gauge', size: 'mini' }, value: 0.62, stale: true, error: { code: 'script-timeout', message: 'timeout' } })
  assert.doesNotMatch(texts(staleMini).join(' '), /62%/)
  assert.match(texts(staleMini).join(' '), /Unavailable/)
})

test('prose values expose their data semantics for the interface font', () => {
  const prose = MetricValue({ metric, inline: false, t, now, card })
  const proseValue = collect(prose, element => element.props?.className === 'value' && element.props['data-kind'] !== undefined)[0]
  assert.equal(proseValue.props['data-kind'], 'text')
  const badge = MetricValue({ metric: { ...metric, display: { type: 'badge' }, value: '¥12.40' }, inline: false, t, now, card })
  assert.equal(texts(badge).join(''), '¥12.40')
})

test('the live card and every preview resolve the same cell labels', () => {
  const labelled = {
    ...card,
    rows: [{ cells: [{ metric: 'm1' }, { metric: 'm2', label: '可用余额', contentLayout: 'stacked' }] }],
  }
  const cardMetrics = [metric, { ...metric, id: 'm2', label: 'Balance' }]
  const view = expandLayout(CardView({
    card: labelled, metrics: cardMetrics, store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
  }))
  const preview = expandLayout(CardPreview({ card: labelled, metrics: cardMetrics, t, now }))
  const labelsOf = tree => collect(tree, element => element.props?.className === 'label')
    .map(element => texts(element).join(''))
  assert.deepEqual(labelsOf(view), ['Metric', '可用余额'], 'a custom display name wins over the metadata name')
  assert.deepEqual(labelsOf(preview), labelsOf(view), 'the preview resolves the same labels as the live card')
})

test('bare cards mark both the live renderer and the shared preview', () => {
  const bareCard = { ...card, bare: true }
  const box = resolveCardBox(bareCard, PLACEMENT_PRESETS['top-right'])
  const view = CardView({
    card: bareCard, metrics: [metric], box, store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
  })
  const preview = CardPreview({ card: bareCard, metrics: [metric], t, now })
  assert.equal(view.props['data-bare'], 'true')
  assert.equal(preview.props['data-bare'], 'true')
  const normalView = CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
  })
  const normalPreview = CardPreview({ card, metrics: [metric], t, now })
  assert.equal(normalView.props['data-bare'], undefined)
  assert.equal(normalPreview.props['data-bare'], undefined)
})

test('compact cards mark both the live renderer and the shared preview', () => {
  const compactCard = { ...card, compact: true }
  const box = resolveCardBox(compactCard, PLACEMENT_PRESETS['top-right'])
  const view = CardView({
    card: compactCard, metrics: [metric], box, store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
  })
  const preview = CardPreview({ card: compactCard, metrics: [metric], t, now })
  assert.equal(view.props['data-compact'], 'true')
  assert.equal(preview.props['data-compact'], 'true')
  const normalView = CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop, cardRef: noop,
  })
  const normalPreview = CardPreview({ card, metrics: [metric], t, now })
  assert.equal(normalView.props['data-compact'], undefined)
  assert.equal(normalPreview.props['data-compact'], undefined)
  const both = CardPreview({ card: { ...card, bare: true, compact: true }, metrics: [metric], t, now })
  assert.equal(both.props['data-bare'], 'true')
  assert.equal(both.props['data-compact'], 'true')
})

test('editor dialogs use the shared form layout while cards never use Form', () => {
  const dialog = CardModal({ ctx, store, t, active: 'en', definitions, state, card, onClose: noop, onSaved: noop, onError: noop })
  const forms = collect(expandLayout(dialog), element => element.type === Form && element.props.labelCol !== undefined)
  assert.ok(forms.length > 0, 'the editor is laid out by the component set form')
  assert.ok(forms.some(form => form.props.layout === 'horizontal'), 'controls sit beside a label column')
  for (const form of forms) {
    assert.deepEqual(form.props.labelCol, { flex: '132px' }, 'the label column has one fixed width')
    assert.deepEqual(form.props.wrapperCol, { flex: 1 })
    assert.equal(form.props.labelAlign, 'left')
  }
  const cardTree = CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  assert.equal(collect(expandLayout(cardTree), element => element.type === Form).length, 0, 'cards stay display-only')
})

test('the page frame is the host column, not a full-width panel', () => {
  const tree = PanelPage({ ctx, store })
  const classes = collect(tree, element => typeof element.props?.className === 'string')
    .flatMap(element => element.props.className.split(/\s+/))
  assert.ok(classes.includes('page'), 'page frame class')
  assert.ok(classes.includes('scroll'), 'scrolling column class')
  assert.ok(classes.includes('col'), 'readable column class')
  assert.ok(!classes.some(name => name.includes('panel')), 'no bordered panel wrapper')
  assert.ok(classes.includes('dsh-ip-arco'), 'the page subtree carries the Arco theme scope')
  const scope = collect(tree, element => element.props?.['data-info-card-arco-scope'] !== undefined)[0]
  assert.ok(scope, 'the page scope is registered for host palette updates')
})

test('the page head carries one title and one tab-specific primary action', () => {
  const previous = state.tab
  try {
    state.tab = 'metrics'
    const metricsTree = BuilderSection({ ctx, store })
    const headings = collect(metricsTree, element => element.type === Typography && element.props.heading !== undefined)
    assert.equal(headings.length, 1, 'exactly one page title')
    assert.equal(texts(headings[0]).join(''), 'Info card')
    const metricLabels = collect(metricsTree, element => element.type === Button).map(element => texts(element).join(''))
    assert.ok(metricLabels.includes('+ New metadata item'), 'metadata primary action')
    assert.ok(!metricLabels.includes('+ New card'), 'cards action stays on the cards tab')
    const tabs = collect(metricsTree, element => element.type === SegmentedTabs)[0].props.tabs
    assert.deepEqual(tabs.map(tab => tab.key), ['platforms', 'metrics', 'cards', 'general'])
    assert.deepEqual(tabs.map(tab => tab.count), [1, 1, 1, undefined])

    state.tab = 'platforms'
    const platformLabels = collect(BuilderSection({ ctx, store }), element => element.type === Button).map(element => texts(element).join(''))
    assert.ok(platformLabels.includes('+ New platform'), 'platforms primary action')
    assert.ok(!platformLabels.includes('+ New metadata item'))

    state.tab = 'metrics'

    state.tab = 'cards'
    const cardLabels = collect(BuilderSection({ ctx, store }), element => element.type === Button).map(element => texts(element).join(''))
    assert.ok(cardLabels.includes('+ New card'), 'cards primary action')
    assert.ok(!cardLabels.includes('+ New metadata item'))

    state.tab = 'general'
    const settingsLabels = collect(BuilderSection({ ctx, store }), element => element.type === Button).map(element => texts(element).join(''))
    assert.ok(!settingsLabels.some(label => label.startsWith('+ ')), 'settings has no create action')
  } finally {
    state.tab = previous
  }
})

test('the page head offers a forced refresh', () => {
  const calls = []
  const refreshStore = { ...store, refresh: force => calls.push(force) }
  const tree = BuilderSection({ ctx, store: refreshStore })
  const button = collect(tree, element => element.type === Button && texts(element).join('') === 'Refresh')[0]
  assert.ok(button, 'refresh action exists')
  button.props.onClick()
  assert.deepEqual(calls, [true], 'the action asks for a forced refresh')
})

test('the metadata editor owns the refresh interval and renders the script editor', () => {
  const normal = MetaModal({
    ctx, store, t, active: 'en', definitions, def: definitions.defs[0], onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const normalText = texts(expandLayout(normal)).join(' ')
  assert.match(normalText, /Refresh interval \(s\)/)
  const editor = collect(normal, element => element.type === ScriptEditor)[0]
  assert.ok(editor, 'the value function is editable')
  assert.match(editor.props.value, /ctx\.integration\.dsh\.balance/)
  const interval = collect(normal, element => element.type === InputNumber && element.props?.min === 5)[0]
  assert.ok(interval, 'the metadata editor accepts the 5-second minimum for user intervals')
  assert.equal(interval.props.step, 5)
  const live = MetaModal({
    ctx, store, t, active: 'en', definitions,
    def: { ...definitions.defs[0], live: 'time' },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.doesNotMatch(texts(expandLayout(live)).join(' '), /Refresh interval/)
  const missing = MetaModal({
    ctx, store, t, active: 'en', definitions,
    def: { ...definitions.defs[0], platform: 'gone' },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.match(texts(expandLayout(missing)).join(' '), /Platform is missing/)
})

test('new metadata and color scripts start with editable function stubs', () => {
  const tree = MetaModal({
    ctx, store, t, active: 'en', definitions, def: null,
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const editors = collect(tree, element => element.type === ScriptEditor)
  assert.ok(editors.some(editor => editor.props.value === DEFAULT_VALUE_SCRIPT), 'the value function is prefilled')
  assert.ok(editors.some(editor => editor.props.value === DEFAULT_COLOR_SCRIPT), 'the color function is prefilled')
  assert.match(editors.find(editor => editor.props.value === DEFAULT_VALUE_SCRIPT).props.value, /ctx, node/)
  assert.match(editors.find(editor => editor.props.value === DEFAULT_COLOR_SCRIPT).props.value, /value, ctx, node/)
  assert.equal(editors[0].props.runtime, undefined)
  assert.equal(editors[1].props.runtime, undefined)
  assert.doesNotMatch(texts(expandLayout(tree)).join(' '), /Node mode can read and write local files/)
})

test('the metadata editor does not inline runtime labels or permission warnings', () => {
  const nodeDef = {
    id: 'node-ui', label: 'Node UI', platform: 'dsh',
    script: 'async function (ctx, node) { return process.version }',
    colorScript: 'async function (value, ctx, node) { return "default" }',
    display: { type: 'text' },
  }
  const nodeTree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: {
      ...definitions,
      defs: [nodeDef],
      scriptRuntimes: { 'node-ui': { script: 'node', colorScript: 'node' } },
      nodeModuleDir: 'C:\\example\\node',
    },
    def: nodeDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const nodeEditors = collect(nodeTree, element => element.type === ScriptEditor)
  assert.equal(nodeEditors[0].props.runtime, undefined)
  assert.equal(nodeEditors[1].props.runtime, undefined)
  const nodeText = texts(expandLayout(nodeTree)).join(' ')
  assert.doesNotMatch(nodeText, /QuickJS/)
  assert.doesNotMatch(nodeText, /Node\.js|Node mode can read|Node module directory/)
  assert.equal(collect(nodeTree, element => element.type === Button && texts(element).join('') === 'Use Node value example').length, 1)

  const quickTree = MetaModal({
    ctx, store, t, active: 'en', definitions,
    def: { ...definitions.defs[0], colorScript: 'async function (value, ctx) { return "success" }' },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const quickEditors = collect(quickTree, element => element.type === ScriptEditor)
  assert.equal(quickEditors[0].props.runtime, undefined)
  assert.equal(quickEditors[1].props.runtime, undefined)
  assert.match(texts(expandLayout(quickTree)).join(' '), /Use Node value example/)
  assert.doesNotMatch(texts(expandLayout(quickTree)).join(' '), /QuickJS|Node\.js|Node mode can read|Node module directory/)
  assert.doesNotMatch(t('helpScriptLabel'), /QuickJS/)
})

test('the platform editor shows a namespace name and its parameters', () => {
  const created = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: null, readOnly: false, onClose: noop, onSaved: noop, onError: noop,
  })
  const createdModal = collect(created, element => typeof element.props?.title === 'string')[0]
  assert.match(createdModal.props.title, /New platform/)
  assert.equal(createdModal.props.className, DIALOG_CLASS, 'the modal root carries the bounded dialog class')
  const createdText = texts(expandLayout(created)).join(' ')
  assert.match(createdText, /Platform parameters/)
  assert.match(createdText, /Add parameter/)
  assert.doesNotMatch(createdText, /Base URL/)
  assert.doesNotMatch(createdText, /Authentication/)
  assert.doesNotMatch(createdText, /Platform type/)

  const builtin = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: definitions.platforms[0], readOnly: true, onClose: noop, onSaved: noop, onError: noop,
  })
  const builtinText = texts(expandLayout(builtin)).join(' ')
  assert.match(builtinText, /Built-in platforms are read-only/)
  assert.match(builtinText, /Metric/, 'the detail lists the metadata that reference this platform')
  assert.match(builtinText, /DeepSeek Harness · Function/, 'each item shows its source label')
})

test('the new platform dialog offers templates and hides the picker while editing', () => {
  const created = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: null, readOnly: false, onClose: noop, onSaved: noop, onError: noop,
  })
  const field = collect(created, element => element.type === Field && element.props?.label === 'Choose template')[0]
  assert.ok(field, 'the create dialog has a template field')
  const select = collect(field, element => Array.isArray(element.props?.options))[0]
  assert.deepEqual(select.props.options.map(option => option.value), ['__none__', 'demo-template'])
  assert.ok(select.props.options.some(option => option.label === 'Blank platform'))
  assert.ok(select.props.options.some(option => option.label === 'Demo template'))

  const editing = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: definitions.platforms[0], readOnly: false,
    onClose: noop, onSaved: noop, onError: noop,
  })
  assert.equal(
    collect(editing, element => element.type === Field && element.props?.label === 'Choose template').length,
    0,
    'editing an existing platform hides the template picker',
  )
})

test('a template summary previews its metadata list and the locked-parameter hint', () => {
  const template = definitions.templates[0]
  const summary = TemplateSummary({ template, t })
  assert.ok(summary)
  assert.equal(summary.props['data-template-summary'], '')
  const text = texts(summary).join(' ')
  assert.match(text, /Template parameter keys and types are locked/)
  assert.match(text, /First item/)
  assert.match(text, /Second item/)
  assert.equal(TemplateSummary({ template: undefined, t }), null)
})

test('template creation sends the template and refreshes definitions and snapshot', async () => {
  const calls = []
  const store = {
    async call(endpoint, payload) { calls.push(['call', endpoint, payload]) },
    async loadDefinitions() { calls.push(['definitions']) },
    async loadSnapshot(endpoint) { calls.push(['snapshot', endpoint]) },
  }
  const payload = { id: 'wttr2', label: 'Weather', params: [] }
  await savePlatform(store, null, payload, { id: 'wttr' }, 'zh-CN')
  assert.deepEqual(calls, [
    ['call', 'platform/define', { platform: payload, templateId: 'wttr', locale: 'zh-CN' }],
    ['definitions'],
    ['snapshot', 'snapshot'],
  ])

  const failedCalls = []
  const failingStore = {
    async call(endpoint, payload) {
      failedCalls.push(['call', endpoint, payload])
      throw new Error('template mismatch')
    },
    async loadDefinitions() { failedCalls.push(['definitions']) },
    async loadSnapshot(endpoint) { failedCalls.push(['snapshot', endpoint]) },
  }
  await assert.rejects(
    savePlatform(failingStore, null, payload, { id: 'wttr' }, 'en'),
    /template mismatch/,
  )
  assert.deepEqual(failedCalls, [['call', 'platform/define', {
    platform: payload, templateId: 'wttr', locale: 'en',
  }]], 'a failed save does not refresh definitions or the snapshot')

  const manualCalls = []
  const manualStore = {
    async call() { manualCalls.push(['call']) },
    async loadDefinitions() { manualCalls.push(['definitions']) },
    async loadSnapshot() { manualCalls.push(['snapshot']) },
  }
  await savePlatform(manualStore, null, payload, null, 'en')
  assert.deepEqual(manualCalls, [['call'], ['definitions']], 'a manual save needs no snapshot reload')
})

test('the platform detail lists items without exposing an interface manager', () => {
  const builtin = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: definitions.platforms[0], readOnly: true, onClose: noop, onSaved: noop, onError: noop,
  })
  const text = texts(expandLayout(builtin)).join(' ')
  assert.match(text, /Metric/)
  assert.doesNotMatch(text, /Add interface/)
})

test('the tabs use the component set with counts and arrow-key switching', () => {
  const calls = []
  const bar = SegmentedTabs({
    label: 'Tabs',
    tabs: [
      { key: 'metrics', label: 'Metadata', count: 1 },
      { key: 'cards', label: 'Cards', count: 2 },
    ],
    value: 'metrics',
    onChange: key => calls.push(key),
  })
  const tabs = collect(bar, element => element.type === Tabs && element.props.activeTab !== undefined)
  assert.equal(tabs.length, 1, 'one tab bar from the component set')
  assert.equal(tabs[0].props.activeTab, 'metrics')
  assert.equal(typeof tabs[0].props.onChange, 'function')
  const panes = collect(bar, element => element.type === Tabs && element.props.title !== undefined)
  assert.equal(panes.length, 2)
  assert.ok(texts(panes[0].props.title).join('').includes('1'), 'the tab count is rendered in its title')
  assert.ok(texts(panes[1].props.title).join('').includes('2'), 'the second tab count is rendered')
  bar.props.onKeyDown({ key: 'ArrowRight', preventDefault: noop })
  bar.props.onKeyDown({ key: 'End', preventDefault: noop })
  bar.props.onKeyDown({ key: 'Home', preventDefault: noop })
  assert.deepEqual(calls, ['cards', 'cards', 'metrics'])
  assert.equal(nextTabKey(['metrics', 'cards'], 'cards', 1), 'metrics')
  assert.equal(nextTabKey(['metrics', 'cards'], 'metrics', -1), 'cards')
  assert.equal(nextTabKey([], 'metrics', 1), 'metrics')
})

test('metadata rows carry status, source and a keyboard-activatable row button', () => {
  const page = MetricsPage({ ctx, store, definitions, state, active: 'en', t, intent: null, onIntentHandled: noop, error: null, onError: noop })
  const rows = collect(page, element => element.type === List && element.props?.['data-row'] !== undefined)
  assert.equal(rows.length, 1)
  const rowText = texts(rows[0]).join(' ')
  assert.match(rowText, /Metric/, 'row title')
  assert.match(rowText, /DeepSeek Harness · Function/, 'platform and script labels, not raw ids')
  assert.match(rowText, /OK/, 'status in words')
  assert.match(rowText, /1 cards/, 'cards referencing the item')
  const rowButton = collect(rows[0], element => element.props?.role === 'button')[0]
  assert.equal(rowButton.props.tabIndex, 0)
  assert.equal(typeof rowButton.props.onKeyDown, 'function')
  assert.match(rowButton.props['aria-label'], /Edit/)
  const dots = collect(rows[0], element => element.type === StateDot)
  assert.equal(dots.length, 1)
  assert.equal(dots[0].props.tone, 'ok')
  const menu = collect(rows[0], element => element.type === RowMenu)[0]
  assert.deepEqual(menu.props.items.map(item => item.key), ['edit', 'remove'])
  assert.equal(typeof menu.props.items[1].confirm.onOk, 'function', 'remove keeps its confirmation')
})

test('row menus start closed with menu semantics', () => {
  const menu = RowMenu({ label: 'More actions', t, items: [{ key: 'edit', label: 'Edit', onSelect: noop }] })
  const trigger = collect(menu, element => element.type === Button)[0]
  assert.equal(trigger.props['aria-haspopup'], 'menu')
  assert.equal(trigger.props['aria-expanded'], false)
  assert.equal(trigger.props['aria-label'], 'More actions')
  const dropdown = collect(menu, element => element.type === Dropdown)[0]
  assert.equal(dropdown.props.popupVisible, false, 'the menu starts closed')
})

test('the attention filter narrows the list and can be cleared from the empty state', () => {
  const errorSnapshot = { ...snapshot, metrics: [{ ...metric, status: 'error' }] }
  const filtered = MetricsPage({
    ctx, store, definitions, state: { ...state, snapshot: errorSnapshot }, active: 'en', t,
    intent: null, onIntentHandled: noop, error: null, onError: noop, attentionOnly: true,
  })
  assert.equal(collect(filtered, element => element.type === List && element.props?.['data-row'] !== undefined).length, 1, 'failing item stays')
  assert.match(texts(filtered, []).join(' '), /Fetch failed/)

  const none = MetricsPage({
    ctx, store, definitions, state, active: 'en', t,
    intent: null, onIntentHandled: noop, error: null, onError: noop, attentionOnly: true,
  })
  assert.equal(collect(none, element => element.type === List && element.props?.['data-row'] !== undefined).length, 0)
  assert.match(texts(none).join(' '), /Nothing needs attention/)
  assert.equal(collect(none, element => element.type === Button && texts(element).join('') === 'Show all').length, 1)
})

test('an empty metadata library offers the create action', () => {
  const blank = { ...definitions, defs: [] }
  const page = MetricsPage({ ctx, store, definitions: blank, state, active: 'en', t, intent: null, onIntentHandled: noop, error: null, onError: noop })
  assert.match(texts(page).join(' '), /No metadata yet/)
  assert.equal(collect(page, element => element.type === Button && texts(element).join('') === '+ New metadata item').length, 1)
})

test('the platforms page lists built-ins read-only and offers the create action', () => {
  const page = PlatformsPage({ ctx, store, definitions, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const rows = collect(page, element => element.type === List && element.props?.['data-row'] !== undefined)
  assert.equal(rows.length, 1)
  const rowText = texts(rows[0]).join(' ')
  assert.match(rowText, /DeepSeek/)
  assert.match(rowText, /Built-in/)
  assert.match(rowText, /1 metadata items/, 'the row shows how many metadata items use the platform')
  assert.match(rowText, /Ready/)
  assert.equal(collect(rows[0], element => element.type === RowMenu).length, 0, 'built-in rows have no actions')

  const empty = PlatformsPage({ ctx, store, definitions: { ...definitions, platforms: [] }, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  assert.match(texts(empty).join(' '), /No platforms yet/)
  assert.equal(collect(empty, element => element.type === Button && texts(element).join('') === '+ New platform').length, 1)
})

test('a user platform row offers edit and remove', () => {
  const user = { ...definitions.platforms[0], id: 'openrouter', label: { en: 'OpenRouter', zh: 'OpenRouter' }, builtin: false, status: 'ready' }
  const page = PlatformsPage({ ctx, store, definitions: { ...definitions, platforms: [user] }, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const row = collect(page, element => element.type === List && element.props?.['data-row'] !== undefined)[0]
  assert.equal(collect(row, element => element.type === RowMenu).length, 1)
})

test('a preset platform row carries the Preset tag and keeps its edit and remove actions', () => {
  const preset = {
    id: 'wttr', label: '天气（wttr.in）', status: 'ready', builtin: false, preset: 'wttr',
    params: [{ key: 'city', label: '城市', type: 'text', value: '' }],
  }
  const page = PlatformsPage({
    ctx, store, definitions: { ...definitions, platforms: [definitions.platforms[0], preset] },
    state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop,
  })
  const rows = collect(page, element => element.type === List && element.props?.['data-row'] !== undefined)
  assert.equal(rows.length, 2)
  const row = rows.find(entry => texts(entry).join(' ').includes('天气（wttr.in）'))
  assert.ok(row)
  const rowText = texts(row).join(' ')
  assert.match(rowText, /Preset/)
  assert.doesNotMatch(rowText, /Built-in/)
  const menus = collect(row, element => element.type === RowMenu)
  assert.equal(menus.length, 1)
  assert.deepEqual(menus[0].props.items.map(item => item.key), ['edit', 'remove'])
  assert.match(texts(page).join(' '), /Preset platforms come with the plugin and stay editable and deletable/)
})

test('card tiles show only the live card and its always-visible actions', () => {
  const page = CardsPage({ store, definitions, state, t, intent: null, onIntentHandled: noop, onNavigate: noop })
  const tiles = collect(page, element => element.type === CardTile)
  assert.equal(tiles.length, 1)
  const tile = CardTile(tiles[0].props)
  assert.equal(collect(tile, element => element.type?.name === 'LivePreview').length, 1, 'the preview is the tile content')
  assert.equal(collect(tile, element => element.props?.['data-actions'] === 'hover').length, 0, 'actions are not hover-gated')
  assert.equal(collect(tile, element => element.type === Button).length, 2, 'edit and remove')
  assert.doesNotMatch(texts(tile).join(' '), /items · /, 'no size/placement summary')
})

test('slot strips read the placement preset and keep explicit heights', () => {
  const fourRows = [{ cells: [{ metric: 'm1' }] }, { cells: [{ metric: 'm1' }] }, { cells: [{ metric: 'm1' }] }, { cells: [{ metric: 'm1' }] }]
  const four = { ...card, id: 'c4', rows: fourRows, width: { unit: '%', value: 100 }, height: { unit: 'px', value: 110 } }
  const sidebarTree = SlotStrip({ slot: 'sidebar.footer.action', cards: [four], layout, store, t, now, wide: true, onOpen: noop })
  const sidebarStrip = collect(sidebarTree, element => element.props?.className === 'slotstrip')[0]
  assert.equal(sidebarStrip.props['data-axis'], 'column')
  const fixedElement = collect(sidebarTree, element => element.type === CardView)[0]
  const fixedCard = fixedElement.type(fixedElement.props)
  assert.equal(fixedCard.props['data-explicit-height'], 'true')
  assert.equal(fixedCard.props.style.height, '110px')
  assert.equal(fixedCard.props.style.width, '100%')

  const autoFour = { ...card, id: 'c5', rows: fourRows, width: { unit: 'auto' }, height: { unit: 'auto' } }
  const autoTree = SlotStrip({ slot: 'sidebar.footer.action', cards: [autoFour], layout, store, t, now, wide: true, onOpen: noop })
  const autoElement = collect(autoTree, element => element.type === CardView)[0]
  const autoCard = autoElement.type(autoElement.props)
  assert.equal(autoCard.props.style.width, '100%')
  assert.equal(autoCard.props.style.height, undefined)

  const bottomTree = SlotStrip({ slot: 'shell.bottom', cards: [autoFour], layout, store, t, now, wide: true, onOpen: noop })
  const bottomStrip = collect(bottomTree, element => element.props?.className === 'slotstrip')[0]
  assert.equal(bottomStrip.props['data-axis'], 'row')
  const bottomElement = collect(bottomTree, element => element.type === CardView)[0]
  const bottomCard = bottomElement.type(bottomElement.props)
  assert.equal(bottomCard.props.style.width, undefined)
})

test('previews resolve percentages and fills against the reference width', () => {
  const half = CardPreview({ card: { ...card, width: { unit: '%', value: 50 } }, metrics: [metric], preset: PLACEMENT_PRESETS['sidebar.footer.action'], referenceWidth: 360 })
  assert.equal(half.props.style.width, '180px')
  assert.equal(collect(expandLayout(half), element => element.props?.className === 'rowgrid').length, 1)

  const four = { ...card, rows: [{ cells: [{ metric: 'm1' }, { metric: 'm1' }, { metric: 'm1' }, { metric: 'm1' }] }] }
  const fill = CardPreview({ card: four, metrics: [metric], preset: PLACEMENT_PRESETS['sidebar.footer.action'], referenceWidth: 360 })
  assert.equal(fill.props.style.width, '360px')
  assert.equal(collect(expandLayout(fill), element => element.props?.className === 'cell').length, 4)

  const px = CardPreview({ card: { ...card, width: { unit: 'px', value: 320 } }, metrics: [metric], preset: PLACEMENT_PRESETS['shell.bottom'], referenceWidth: 360 })
  assert.equal(px.props.style.width, '320px')
})

test('cards render rows of equal-width cells', () => {
  const mixed = {
    ...card,
    rows: [
      { cells: [{ metric: 'm1' }, { metric: 'm2' }] },
      { cells: [{ metric: 'm1' }] },
    ],
  }
  const second = { ...metric, id: 'm2', label: 'Second', text: '7' }
  const tree = CardView({
    card: mixed, metrics: [metric, second, metric], box: resolveCardBox(mixed, PLACEMENT_PRESETS['top-right']),
    store, t, now, index: 0, count: 1, onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  const rows = collect(tree, element => element.type === CellRow)
  assert.equal(rows.length, 2)
  const first = CellRow(rows[0].props)
  const secondRow = CellRow(rows[1].props)
  assert.equal(first.props['data-cells'], 2, 'two cells share the first row')
  assert.equal(secondRow.props['data-cells'], 1, 'the single cell fills the second row')
  assert.equal(collect(first, element => element.type === MetricCell).length, 2, 'multi-cell rows use the cell primitive')
})

test('cells carry their stacked content layout', () => {
  const stacked = { ...card, rows: [{ cells: [{ metric: 'm1', contentLayout: 'stacked' }, { metric: 'm1' }] }] }
  const tree = CardView({
    card: stacked, metrics: [metric, metric], box: resolveCardBox(stacked, PLACEMENT_PRESETS['top-right']),
    store, t, now, index: 0, count: 1, onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  const cells = collect(expandLayout(tree), element => element.props?.className === 'cell')
  assert.equal(cells.length, 2)
  assert.equal(cells[0].props['data-cell-layout'], 'stacked')
  assert.equal(cells[1].props['data-cell-layout'], undefined, 'the default left/right cell stays unmarked')
})

test('cards render the label as a title above the rows, and blank labels render no title node', () => {
  const viewProps = { card, metrics: [metric], store, t, now, index: 0, count: 1, onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop }
  const view = CardView({ ...viewProps, box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']) })
  const previewProps = { card, metrics: [metric], emptyHint: 'Empty', preset: PLACEMENT_PRESETS.preview, referenceWidth: 360, t, now }
  const preview = CardPreview(previewProps)
  for (const tree of [view, preview]) {
    const titles = collect(expandLayout(tree), element => element.props?.className === 'title')
    assert.equal(titles.length, 1)
    assert.equal(texts(titles[0]).join(''), 'Card')
    assert.equal(titles[0].props['data-card-title'], '')
  }
  const order = collect(expandLayout(view), element => ['title', 'body', 'rows'].includes(element.props?.className))
    .map(element => element.props.className)
  assert.deepEqual(order, ['title', 'body', 'rows'], 'the title sits on the shell, outside the clipped body')

  for (const label of [null, '', '   ', undefined]) {
    const blankCard = { ...card, label }
    const blankView = CardView({ ...viewProps, card: blankCard, box: resolveCardBox(blankCard, PLACEMENT_PRESETS['top-right']) })
    const blankPreview = CardPreview({ ...previewProps, card: blankCard })
    for (const tree of [blankView, blankPreview]) {
      const expanded = expandLayout(tree)
      assert.equal(collect(expanded, element => element.props?.className === 'title').length, 0, `label ${JSON.stringify(label)} renders no title node`)
      assert.equal(collect(expanded, element => element.props?.className === 'rows').length, 1)
    }
  }

  const emptyPreview = CardPreview({ ...previewProps, card: { ...card, rows: [] }, metrics: [] })
  assert.equal(collect(expandLayout(emptyPreview), element => element.props?.className === 'title').length, 1)
  assert.equal(collect(expandLayout(emptyPreview), element => element.props?.className === 'hint').length, 1)
})

test('single-cell cards keep the metadata label and accessible titles use the normalized label', () => {
  const expanded = expandLayout(CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']),
    store, t, now, index: 0, count: 1, onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  }))
  const labels = collect(expanded, element => element.props?.className === 'label')
  assert.equal(texts(labels[0]).join(''), 'Metric', 'the cell keeps its metadata label under the card title')

  const popover = label => CardPopover({
    card: { ...card, label }, metrics: [metric], anchor: { left: 0, top: 0, right: 100, bottom: 50 },
    store, t, now, onClose: noop, onEdit: noop,
  })
  const heading = tree => texts(collect(expandLayout(tree), element => element.type === 'h4')[0]).join('')
  assert.equal(heading(popover('Card')), 'Card')
  assert.equal(heading(popover('   ')), 'Metric', 'a blank title falls back to the metadata label')

  const slotStore = label => ({
    ...store,
    getSnapshot: () => ({
      ...state,
      layout: {
        ...layout,
        cards: [{ ...card, label, anchor: { kind: 'slot', slot: 'sidebar.footer.action', order: 0, fallback: 'hide' } }],
      },
    }),
  })
  const dot = label => collect(expandLayout(SlotEntry({ ctx, store: slotStore(label), slot: 'sidebar.footer.action', wide: false })),
    element => element.type === 'button' && element.props?.['aria-label'] !== undefined)[0]
  assert.equal(dot('Card').props['aria-label'], 'Card')
  assert.equal(dot('   ').props['aria-label'], 'Details', 'a blank title falls back in the rail dot label')
})

test('a cell display label overrides the metadata label and falls back when cleared', () => {
  const viewOf = (cell, metrics = [metric]) => {
    const labeled = { ...card, rows: [{ cells: [cell] }] }
    return CardView({
      card: labeled, metrics, box: resolveCardBox(labeled, PLACEMENT_PRESETS['top-right']),
      store, t, now, index: 0, count: 1, onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
    })
  }
  const previewOf = (cell, metrics = [metric]) => CardPreview({
    card: { ...card, rows: [{ cells: [cell] }] }, metrics, emptyHint: 'Empty',
    preset: PLACEMENT_PRESETS.preview, referenceWidth: 360, t, now,
  })
  for (const tree of [viewOf({ metric: 'm1', label: 'Short' }), previewOf({ metric: 'm1', label: 'Short' })]) {
    const labels = collect(expandLayout(tree), element => element.props?.className === 'label')
    assert.equal(texts(labels[0]).join(''), 'Short', 'both the live card and the shared preview use the cell label')
  }
  for (const label of [undefined, '', '   ']) {
    const tree = viewOf({ metric: 'm1', label })
    const labels = collect(expandLayout(tree), element => element.props?.className === 'label')
    assert.equal(texts(labels[0]).join(''), 'Metric', `label ${JSON.stringify(label)} falls back to the metadata label`)
  }
  const renamed = { ...metric, label: 'Renamed' }
  assert.equal(
    texts(collect(expandLayout(viewOf({ metric: 'm1' }, [renamed])), element => element.props?.className === 'label')[0]).join(''),
    'Renamed',
    'a cell without an override follows a metadata rename',
  )
  assert.equal(
    texts(collect(expandLayout(viewOf({ metric: 'm1', label: 'Short' }, [renamed])), element => element.props?.className === 'label')[0]).join(''),
    'Short',
    'a cell with an override keeps its label after a metadata rename',
  )
  assert.equal(
    texts(collect(expandLayout(viewOf({ metric: 'missing', label: 'Kept' }, [undefined])), element => element.props?.className === 'label')[0]).join(''),
    'Kept',
    'a missing metadata item still keeps an explicit cell label',
  )
})

test('the card editor offers rows, cells and the incomplete hint', () => {
  const filled = CardModal({
    ctx, store, definitions, state, t, active: 'en', card, onClose: noop, onSaved: noop, onError: noop,
  })
  const filledText = texts(expandLayout(filled)).join(' ')
  assert.match(filledText, /Content/)
  assert.match(filledText, /\+ Add row/)
  assert.match(filledText, /\+ Add cell/)
  const empty = CardModal({
    ctx, store, definitions, state, t, active: 'en', card: null, onClose: noop, onSaved: noop, onError: noop,
  })
  assert.match(texts(expandLayout(empty)).join(' '), /Some cells have no metadata/)
  const modal = collect(empty, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
  const footer = expandLayout(modal.props.footer)
  const save = collect(footer, element => element.props?.disabled === true && texts(element).join('') === 'Save')
  assert.equal(save.length, 1, 'saving an incomplete card is disabled')
})

test('the card editor exposes the hide-background switch and keeps the colors', () => {
  const bareCard = { ...card, bare: true }
  const tree = CardModal({
    ctx, store, definitions, state, t, active: 'en', card: bareCard, onClose: noop, onSaved: noop, onError: noop,
  })
  const field = collect(tree, element => element.type === Field && element.props?.label === 'Hide background')[0]
  assert.ok(field, 'the appearance section has a hide-background field')
  const toggle = collect(field, element => element.type === Switch)[0]
  assert.ok(toggle, 'the field uses a Switch')
  assert.equal(toggle.props.checked, true, 'an existing bare card opens with the switch on')
  assert.equal(toggle.props['aria-label'], 'Hide background', 'the switch has an accessible name')
  assert.equal(typeof toggle.props.onChange, 'function')
  const pickers = collect(tree, element => element.type === ColorPicker)
  assert.equal(pickers.length, 2)
  assert.equal(pickers[0].props.disabled, true, 'the background picker is disabled while the background is hidden')
  assert.equal(pickers[0].props.value, '#112233', 'the stored background color stays in the draft')
  assert.notEqual(pickers[1].props.disabled, true, 'the text color stays editable')
  const follow = collect(tree, element => element.type === Button && texts(element).join('') === 'Follow theme')
  assert.equal(follow[0].props.disabled, true, 'the background follow-theme button is disabled')
  assert.notEqual(follow[1].props.disabled, true, 'the text follow-theme button stays enabled')
  const preview = collect(tree, element => element.type === CardPreview)[0]
  assert.equal(preview.props.card.bare, true, 'the live preview receives the bare draft')

  const saved = []
  const captureStore = { ...store, mutateLayout: update => saved.push(update(state.layout)) }
  const saving = CardModal({
    ctx, store: captureStore, definitions, state, t, active: 'en', card: bareCard,
    onClose: noop, onSaved: noop, onError: noop,
  })
  const modal = collect(saving, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
  const save = collect(expandLayout(modal.props.footer), element => element.props?.children === 'Save' && typeof element.props?.onClick === 'function')[0]
  save.props.onClick()
  assert.equal(saved[0].cards[0].bare, true)
  assert.deepEqual(saved[0].cards[0].colors, { background: '#112233', text: '#ffffff' })

  const legacy = CardModal({
    ctx, store, definitions, state, t, active: 'en', card, onClose: noop, onSaved: noop, onError: noop,
  })
  const legacyToggle = collect(legacy, element => element.type === Switch)[0]
  assert.equal(legacyToggle.props.checked, false, 'a legacy card starts with the switch off')
})

test('the card editor exposes the compact-mode switch and saves it', () => {
  const compactCard = { ...card, compact: true }
  const tree = CardModal({
    ctx, store, definitions, state, t, active: 'en', card: compactCard, onClose: noop, onSaved: noop, onError: noop,
  })
  const field = collect(tree, element => element.type === Field && element.props?.label === 'Compact mode')[0]
  assert.ok(field, 'the appearance section has a compact-mode field')
  const toggle = collect(field, element => element.type === Switch)[0]
  assert.ok(toggle, 'the compact-mode field uses a Switch')
  assert.equal(toggle.props.checked, true, 'an existing compact card opens with the switch on')
  assert.equal(toggle.props['aria-label'], 'Compact mode', 'the compact switch has an accessible name')
  assert.equal(typeof toggle.props.onChange, 'function')
  const preview = collect(tree, element => element.type === CardPreview)[0]
  assert.equal(preview.props.card.compact, true, 'the live preview receives the compact draft')

  const saved = []
  const captureStore = { ...store, mutateLayout: update => saved.push(update(state.layout)) }
  const saving = CardModal({
    ctx, store: captureStore, definitions, state, t, active: 'en', card: compactCard,
    onClose: noop, onSaved: noop, onError: noop,
  })
  const modal = collect(saving, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
  const save = collect(expandLayout(modal.props.footer), element => element.props?.children === 'Save' && typeof element.props?.onClick === 'function')[0]
  save.props.onClick()
  assert.equal(saved[0].cards[0].compact, true)
  assert.equal(saved[0].cards[0].bare, false, 'compact mode does not change the background setting')
  assert.deepEqual(saved[0].cards[0].colors, { background: '#112233', text: '#ffffff' })

  const legacy = CardModal({
    ctx, store, definitions, state, t, active: 'en', card, onClose: noop, onSaved: noop, onError: noop,
  })
  const legacyToggle = collect(collect(legacy, element => element.type === Field && element.props?.label === 'Compact mode')[0], element => element.type === Switch)[0]
  assert.equal(legacyToggle.props.checked, false, 'a legacy card starts with compact mode off')
})

test('the card editor labels the title field, previews a blank title and saves it as null', () => {
  const filled = CardModal({
    ctx, store, definitions, state, t, active: 'en', card, onClose: noop, onSaved: noop, onError: noop,
  })
  const field = collect(filled, element => element.type === Field && element.props?.label === 'Title')[0]
  assert.ok(field, 'the title field uses the card title label')
  assert.match(field.props.help, /top of the card/)
  const input = collect(field, element => element.props?.maxLength === 40)[0]
  assert.equal(input.props.value, 'Card', 'the title field is prefilled')

  const saved = []
  const captureStore = { ...store, mutateLayout: update => saved.push(update(state.layout)) }
  const blank = CardModal({
    ctx, store: captureStore, definitions, state, t, active: 'en', card: { ...card, label: '   ' },
    onClose: noop, onSaved: noop, onError: noop,
  })
  const preview = collect(blank, element => element.type === CardPreview)[0]
  assert.ok(preview)
  const previewTree = expandLayout(CardPreview(preview.props))
  assert.equal(collect(previewTree, element => element.props?.className === 'title').length, 0, 'a blank draft renders no title in the preview')

  const modal = collect(blank, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
  const footer = expandLayout(modal.props.footer)
  const save = collect(footer, element => element.props?.children === 'Save' && typeof element.props?.onClick === 'function')[0]
  assert.ok(save)
  save.props.onClick()
  assert.equal(saved.length, 1)
  assert.equal(saved[0].cards[0].label, null)
})

test('the card editor exposes a cell display label input and keeps blank labels out of the saved layout', () => {
  const labeledCard = { ...card, rows: [{ cells: [{ metric: 'm1', label: 'Short' }] }] }
  const labeled = CardModal({
    ctx, store, definitions, state, t, active: 'en', card: labeledCard, onClose: noop, onSaved: noop, onError: noop,
  })
  const input = collect(labeled, element => element.props?.['aria-label'] === 'Display label')[0]
  assert.ok(input, 'each cell has a display label input')
  assert.equal(input.props.value, 'Short')
  assert.equal(input.props.maxLength, 40)
  assert.equal(input.props.placeholder, 'Leave blank to use: Metric')
  const fieldLabels = collect(labeled, element => element.props?.className === 'cellfieldlabel')
    .map(element => texts(element).join(''))
  assert.deepEqual(fieldLabels, ['Metadata', 'Display label'], 'both cell inputs carry a label on the left')
  const previewElement = collect(labeled, element => element.type === CardPreview)[0]
  const previewLabels = collect(expandLayout(CardPreview(previewElement.props)), element => element.props?.className === 'label')
  assert.equal(texts(previewLabels[0]).join(''), 'Short', 'the editor preview uses the cell label')

  const saved = []
  const captureStore = { ...store, mutateLayout: update => saved.push(update(state.layout)) }
  const blankCard = { ...card, rows: [{ cells: [{ metric: 'm1', label: '   ' }] }] }
  const blank = CardModal({
    ctx, store: captureStore, definitions, state, t, active: 'en', card: blankCard,
    onClose: noop, onSaved: noop, onError: noop,
  })
  const blankInput = collect(blank, element => element.props?.['aria-label'] === 'Display label')[0]
  assert.equal(blankInput.props.value, '', 'a whitespace-only stored label is treated as unset')
  const modal = collect(blank, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
  const save = collect(expandLayout(modal.props.footer), element => element.props?.children === 'Save' && typeof element.props?.onClick === 'function')[0]
  assert.ok(save)
  save.props.onClick()
  assert.equal(saved.length, 1)
  assert.equal(saved[0].cards[0].rows[0].cells[0].label, undefined, 'blank labels are omitted from the saved cell')
})

test('the card editor offers one layout toggle per cell', () => {
  const stacked = { ...card, rows: [{ cells: [{ metric: 'm1', contentLayout: 'stacked' }, { metric: 'm1' }] }] }
  const tree = CardModal({
    ctx, store, definitions, state, t, active: 'en', card: stacked, onClose: noop, onSaved: noop, onError: noop,
  })
  const toggles = collect(tree, element => element.type === IconButton
    && typeof element.props.label === 'string' && element.props.label.startsWith('Content layout'))
  assert.equal(toggles.length, 2)
  assert.equal(toggles[0].props.label, 'Content layout: Stacked → Side by side')
  assert.equal(toggles[1].props.label, 'Content layout: Side by side → Stacked')
})

test('an empty card grid offers the create action', () => {
  const page = CardsPage({
    store, definitions, state: { ...state, layout: { ...layout, cards: [] } }, t,
    intent: null, onIntentHandled: noop, onNavigate: noop,
  })
  assert.match(texts(page).join(' '), /No cards yet/)
  assert.equal(collect(page, element => element.type === Button && texts(element).join('') === '+ New card').length, 1)
})

test('settings split into policy and configuration, and save starts disabled', () => {
  const page = SettingsPage({ store, definitions, state, t, setFormError: noop })
  const headings = collect(page, element => element.type === Typography && element.props.bold === true).map(element => texts(element).join(''))
  assert.deepEqual(headings, ['Refresh policy', 'Configuration'])
  assert.match(texts(page).join(' '), /\/tmp\/info-card/)
  const save = collect(page, element => element.type === Button && texts(element).join('') === 'Save')[0]
  assert.equal(save.props.disabled, true, 'no unsaved change means no save')
})

test('the shared page error can be dismissed manually', () => {
  let closed = 0
  const tree = DismissibleError({
    error: { code: '', message: 'Unexpected end of JSON input' },
    onClose: () => { closed += 1 },
  })
  const alert = collect(tree, element => element.type === Alert)[0]
  assert.ok(alert)
  assert.equal(alert.props.closable, true)
  assert.match(texts(alert).join(' '), /Unexpected end of JSON input/)
  alert.props.onClose()
  assert.equal(closed, 1)
  assert.equal(DismissibleError({ error: null, onClose: noop }), null)
})

test('the overlay hosts the in-place card editor', () => {
  const editingState = { ...state, cardEditor: { cardId: 'c1', trigger: null } }
  const editingStore = { ...store, getSnapshot: () => editingState, closeCardEditor: noop }
  const tree = InfoPanel({ ctx, store: editingStore })
  const host = collect(tree, element => element.type === CardEditorHost)[0]
  assert.ok(host, 'the overlay mounts the editor host')
  const rendered = host.type(host.props)
  const modals = collect(rendered, element => element.type === CardModal)
  assert.equal(modals.length, 1, 'the shared editor renders for the requested card')
  assert.equal(modals[0].props.card.id, 'c1')
})

test('a docking preview shows all four edge zones and highlights the matched ones while preserving slot outlines', () => {
  const drag = {
    cardId: 'c1',
    label: 'Card',
    x: 0,
    y: 0,
    active: true,
    source: { kind: 'free' },
    axis: 'column',
    mode: 'pin',
    rects: { 'shell.bottom': { left: 0, top: 700, width: 1000, height: 100 } },
    target: undefined,
    sort: null,
    snap: {
      horizontal: 'right',
      vertical: 'bottom',
      snapped: true,
      left: 884,
      top: 734,
      width: 100,
      height: 50,
    },
  }
  const dragState = { ...state, drag }
  const tree = InfoPanel({ ctx, store: { ...store, getSnapshot: () => dragState } })
  const zones = collect(tree, element => element.props?.['data-dock-zone'] !== undefined)
    .map(element => ({
      edge: element.props['data-dock-zone'],
      active: element.props['data-active'],
      width: element.props.style?.width,
      height: element.props.style?.height,
      left: element.props.style?.left,
      right: element.props.style?.right,
      top: element.props.style?.top,
      bottom: element.props.style?.bottom,
    }))
  const bandInset = DOCK_INSET - EDGE_ZONE
  assert.deepEqual(zones, [
    { edge: 'left', active: 'false', width: EDGE_ZONE, height: undefined, left: bandInset, right: undefined, top: undefined, bottom: undefined },
    { edge: 'right', active: 'true', width: EDGE_ZONE, height: undefined, left: undefined, right: bandInset, top: undefined, bottom: undefined },
    { edge: 'top', active: 'false', width: undefined, height: EDGE_ZONE, left: undefined, right: undefined, top: `calc(var(--dsh-frame-top-clearance, 0px) + ${bandInset}px)`, bottom: undefined },
    { edge: 'bottom', active: 'true', width: undefined, height: EDGE_ZONE, left: undefined, right: undefined, top: undefined, bottom: bandInset },
  ])
  assert.equal(collect(tree, element => element.props?.className === 'dragmask').length, 1)
  assert.equal(collect(tree, element => element.props?.className === 'slotOutline').length, 1)
})

test('card surfaces tolerate missing card documents in a layout', () => {
  const dirtyState = { ...state, layout: { ...layout, cards: [card, null, undefined] } }
  const dirtyStore = { ...store, getSnapshot: () => dirtyState }
  assert.doesNotThrow(() => InfoPanel({ ctx, store: dirtyStore }))
  assert.doesNotThrow(() => SlotEntry({ ctx, store: dirtyStore, slot: 'shell.bottom', wide: true }))
  assert.doesNotThrow(() => CardsPage({
    store: dirtyStore, definitions, state: dirtyState, t, intent: null,
    onIntentHandled: noop, onNavigate: noop,
  }))
})

test('edge anchors render independent cards with their 16px docking offsets', () => {
  const edgeCard = (id, anchor) => ({ ...card, id, label: null, anchor })
  const cards = [
    edgeCard('right-card', { kind: 'edge', edge: 'right', y: 120 }),
    edgeCard('left-card', { kind: 'edge', edge: 'left', y: 220 }),
    edgeCard('top-card', { kind: 'edge', edge: 'top', x: 320 }),
    edgeCard('bottom-card', { kind: 'edge', edge: 'bottom', x: 420 }),
  ]
  const edgeState = { ...state, layout: { ...layout, cards } }
  const tree = expandLayout(InfoPanel({ ctx, store: { ...store, getSnapshot: () => edgeState } }))
  const wrappers = collect(tree, element => element.props?.className === 'edge')
  assert.equal(wrappers.length, 4)
  const styles = wrappers.map(wrapper => wrapper.props.style)
  assert.equal(styles[0].right, 16)
  assert.equal(styles[0].top, 120)
  assert.equal(styles[0].left, undefined)
  assert.equal(styles[1].left, 16)
  assert.equal(styles[1].top, 220)
  assert.equal(styles[1].right, undefined)
  assert.match(styles[2].top, /--dsh-frame-top-clearance/)
  assert.equal(styles[2].left, 320)
  assert.equal(styles[3].bottom, 16)
  assert.equal(styles[3].left, 420)
  assert.deepEqual(
    collect(tree, element => element.type === CardView).map(element => element.props.card.id),
    cards.map(card => card.id),
  )
})

test('saving an edge-docked card preserves its edge anchor and previews the window-edge preset', () => {
  for (const anchor of [
    { kind: 'edge', edge: 'bottom', x: 120 },
    { kind: 'edge', edge: 'right', y: 150 },
  ]) {
    const dockedCard = {
      ...card,
      id: 'docked',
      label: 'Docked',
      width: { unit: 'px', value: 320 },
      height: { unit: 'px', value: 110 },
      anchor,
    }
    const dockedLayout = { ...layout, cards: [dockedCard] }
    const dockedState = { ...state, layout: dockedLayout }
    const saved = []
    const captureStore = {
      ...store,
      getSnapshot: () => dockedState,
      mutateLayout: update => saved.push(update(dockedLayout)),
    }
    const tree = CardModal({
      ctx, store: captureStore, definitions, state: dockedState, t, active: 'en', card: dockedCard,
      onClose: noop, onSaved: noop, onError: noop,
    })
    const preview = collect(tree, element => element.type === CardPreview)[0]
    assert.equal(preview.props.preset.id, 'window-edge')
    const modal = collect(tree, element => element.props?.visible === true && element.props?.footer !== undefined)[0]
    const footer = expandLayout(modal.props.footer)
    const save = collect(footer, element => element.props?.children === 'Save' && typeof element.props?.onClick === 'function')[0]
    assert.ok(save)
    save.props.onClick()
    assert.deepEqual(saved[0].cards[0].anchor, anchor)
  }
})

test('the card menu offers edit and remove with menu semantics', () => {
  const menu = CardMenu({ t, style: { left: 0, top: 0 }, onEdit: noop, onDelete: noop })
  const surfaces = collect(menu, element => element.props?.role === 'menu')
  assert.equal(surfaces.length, 1)
  assert.equal(surfaces[0].props['aria-label'], 'More actions')
  const items = collect(menu, element => element.props?.role === 'menuitem')
  assert.deepEqual(items.map(item => texts(item).join('')), ['Edit', 'Remove'])
  const confirm = collect(menu, element => typeof element.props?.onOk === 'function' && element.props?.title === 'Delete this card?')
  assert.equal(confirm.length, 1, 'Remove is wrapped in a confirmation')
})

test('the card exposes a three-dot menu trigger and starts collapsed', () => {
  const tree = CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  const trigger = collect(tree, element => element.type === 'button' && element.props['aria-haspopup'] === 'menu')[0]
  assert.ok(trigger, 'the trigger carries the menu popup semantics')
  assert.equal(trigger.props['aria-expanded'], false)
  assert.equal(trigger.props['aria-label'], 'More actions')
})

test('the card exposes a scoped refresh action beside the menu trigger', () => {
  const calls = []
  const refreshStore = { ...store, refreshMetrics: async ids => { calls.push(ids) } }
  const tree = CardView({
    card, metrics: [metric], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store: refreshStore, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  assert.equal(collect(tree, element => element.props?.className === 'actions').length, 1, 'both actions share one chrome container')
  const action = collect(tree, element => element.type === CardRefreshButton)[0]
  assert.ok(action, 'the refresh action exists')
  assert.equal(action.props.busy, false)
  const refresh = collect(CardRefreshButton(action.props), element => element.type === 'button')[0]
  assert.equal(refresh.props['aria-label'], 'Refresh card')
  assert.equal(refresh.props.title, 'Refresh card')
  refresh.props.onClick({ stopPropagation: noop })
  assert.deepEqual(calls, [['m1']], 'the action asks for this card metadata only')

  const live = { ...metric, live: 'time' }
  const liveTree = CardView({
    card, metrics: [live], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  assert.equal(collect(liveTree, element => element.type === CardRefreshButton).length, 0, 'a live-only card has nothing to fetch')

})

test('the refresh action renders its busy state', () => {
  const idle = CardRefreshButton({ busy: false, onRefresh: noop, t })
  const busy = CardRefreshButton({ busy: true, onRefresh: noop, t })
  const idleButton = collect(idle, element => element.type === 'button')[0]
  const busyButton = collect(busy, element => element.type === 'button')[0]
  assert.equal(idleButton.props['aria-busy'], undefined)
  assert.equal(idleButton.props.disabled, false)
  assert.equal(busyButton.props['aria-busy'], 'true')
  assert.equal(busyButton.props.disabled, true)
  assert.equal(busyButton.props['data-card-refresh'], '')
})

test('a slot strip renders the live sort preview with a placeholder', () => {
  const second = { ...card, id: 'c2', label: 'Card B' }
  const cards = [card, second]
  const previewState = {
    ...state,
    drag: {
      active: true, mode: 'sort', cardId: 'c2',
      source: { kind: 'slot', slot: 'shell.bottom' },
      sort: { ids: ['c2', 'c1'], target: 0 },
    },
  }
  const previewStore = { ...store, getSnapshot: () => previewState }
  const tree = SlotStrip({ slot: 'shell.bottom', cards, layout, store: previewStore, t, now, wide: true, onOpen: noop })
  const views = collect(tree, element => element.type === CardView)
  assert.deepEqual(views.map(view => view.props.card.id), ['c2', 'c1'])
  const first = views[0].type(views[0].props)
  const secondView = views[1].type(views[1].props)
  assert.equal(first.props['data-sort-placeholder'], 'true')
  assert.equal(secondView.props['data-sort-placeholder'], undefined)
})

test('a corner stack renders the live sort preview too', () => {
  const second = { ...card, id: 'c2', label: 'Card B' }
  const stackLayout = { ...layout, cards: [card, second] }
  const previewState = {
    ...state,
    layout: stackLayout,
    drag: {
      active: true, mode: 'sort', cardId: 'c2',
      source: { kind: 'floating', zone: 'top-right' },
      sort: { ids: ['c2', 'c1'], target: 0 },
    },
  }
  const previewStore = { ...store, getSnapshot: () => previewState }
  const tree = Stack({ zone: 'top-right', cards: [card, second], layout: stackLayout, store: previewStore, t, now, onOpen: noop })
  const views = collect(tree, element => element.type === CardView)
  assert.deepEqual(views.map(view => view.props.card.id), ['c2', 'c1'])
  const first = views[0].type(views[0].props)
  assert.equal(first.props['data-sort-placeholder'], 'true')
})

test('a corner stack keeps a card with stored left alignment at its corner', () => {
  const aligned = { ...card, align: { horizontal: 'left', vertical: 'top' } }
  for (const zone of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
    const tree = Stack({ zone, cards: [aligned], layout, store, t, now, onOpen: noop })
    const view = collect(tree, element => element.type === CardView)[0]
    assert.equal(
      view.props.box.align.alignSelf,
      zone.endsWith('left') ? 'flex-start' : 'flex-end',
      `the ${zone} stack owns the horizontal seat`,
    )
  }
})

test('a script color tints the readout with the host semantic tokens', () => {
  const colorOf = variant => {
    const tree = MetricValue({ metric: variant, inline: false, t, now, card })
    const styled = collect(tree, element => typeof element.props?.style?.color === 'string')
    return styled[0]?.props.style.color
  }
  assert.equal(colorOf({ ...metric, color: 'danger' }), 'var(--dsw-alias-state-error-primary)')
  assert.equal(colorOf({ ...metric, color: 'success' }), 'var(--dsw-alias-state-success-primary)')
  assert.equal(colorOf({ ...metric, color: '#123456' }), '#123456')
  assert.equal(colorOf(metric), undefined, 'no color keeps the default styling')
  const badge = colorOf({ ...metric, color: 'warn', display: { type: 'badge' }, value: '90%' })
  assert.equal(badge, 'var(--dsw-alias-state-warn-primary)')
})

test('built-in metadata is a group that opens on demand and advertises color editing', () => {
  const defs = [{ id: 'sys-clock', label: 'Time', locked: true, preset: 'system', interface: 'clock' }]
  const renderRow = def => ({ type: 'li', props: { 'data-row': def.id }, children: [] })
  const collapsed = BuiltinGroup({ defs, attention: 0, open: false, onToggle: noop, t, renderRow })
  const collapsedText = texts(collapsed).join(' ')
  assert.match(collapsedText, /Built-in/)
  assert.match(collapsedText, /Color and gauge size editable/)
  assert.doesNotMatch(collapsedText, /Time/, 'a collapsed group hides its rows')

  const expanded = BuiltinGroup({ defs, attention: 1, open: true, onToggle: noop, t, renderRow })
  assert.equal(collect(expanded, element => element.props?.['data-row'] === 'sys-clock').length, 1)
  assert.match(texts(expanded).join(' '), /1 need attention/)
})

test('the metadata editor unlocks only the color function for built-in items', () => {
  const builtinDef = {
    id: 'sys-clock', label: 'Time', platform: 'system', live: 'time',
    display: { type: 'text' }, locked: true,
  }
  const tree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: { ...definitions, defs: [...definitions.defs, builtinDef] },
    def: builtinDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const expanded = expandLayout(tree)
  assert.match(texts(expanded).join(' '), /only allows editing the color function/)
  const inputs = collect(expanded, element => element.type === Input)
  assert.ok(inputs.length > 0)
  assert.ok(inputs.every(input => input.props.disabled === true), 'name input is read-only')
  const selects = collect(expanded, element => element.type === Select && Array.isArray(element.props.options))
  assert.ok(selects.length > 0)
  assert.ok(selects.every(select => select.props.disabled === true), 'platform and display selects are read-only')
  const editors = collect(tree, element => element.type === ScriptEditor)
  assert.equal(editors.length, 2)
  assert.equal(editors[0].props.readOnly, true, 'the value function is read-only')
  assert.notEqual(editors[1].props.readOnly, true, 'the color function stays editable')
})

test('the metadata editor offers the four gauge sizes only for gauge definitions', () => {
  const gaugeDef = { ...definitions.defs[0], id: 'gauge-default', display: { type: 'gauge' } }
  const gaugeTree = MetaModal({
    ctx, store, t, active: 'en', definitions: { ...definitions, defs: [gaugeDef] },
    def: gaugeDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.match(texts(expandLayout(gaugeTree)).join(' '), /Gauge size/)
  const isSizeSelect = element => Array.isArray(element.props?.options)
    && element.props.options.length === 4
    && element.props.options.every(option => ['mini', 'small', 'default', 'large'].includes(option.value))
  const sizeSelect = collect(gaugeTree, isSizeSelect)[0]
  assert.ok(sizeSelect, 'a gauge editor renders a size select')
  assert.equal(sizeSelect.props.value, 'small', 'a missing size defaults to small')
  assert.deepEqual(sizeSelect.props.options.map(option => option.value), ['mini', 'small', 'default', 'large'])
  assert.notEqual(sizeSelect.props.disabled, true, 'user gauge sizes are editable')

  const largeDef = { ...gaugeDef, display: { type: 'gauge', size: 'large' } }
  const largeTree = MetaModal({
    ctx, store, t, active: 'en', definitions: { ...definitions, defs: [largeDef] },
    def: largeDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.equal(collect(largeTree, isSizeSelect)[0].props.value, 'large', 'an explicit gauge size round-trips into the editor')

  const textTree = MetaModal({
    ctx, store, t, active: 'en', definitions, def: definitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.equal(collect(textTree, isSizeSelect).length, 0, 'non-gauge definitions do not get a gauge size control')
})

test('the metadata editor lets built-in gauges change their gauge size', () => {
  const builtinGaugeDef = {
    id: 'sys-cpu-usage', label: 'CPU usage', platform: 'system',
    script: 'async function (ctx) { return await ctx.system.cpuUsage }',
    display: { type: 'gauge', size: 'large' }, locked: true,
  }
  const tree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: { ...definitions, defs: [...definitions.defs, builtinGaugeDef] },
    def: builtinGaugeDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const expanded = expandLayout(tree)
  assert.match(texts(expanded).join(' '), /editing the color function and gauge size/)
  const selects = collect(expanded, element => element.type === Select && Array.isArray(element.props.options))
  const displaySelect = selects.find(element => element.props.options.some(option => option.value === 'gauge'))
  assert.equal(displaySelect.props.disabled, true, 'the built-in display form stays fixed')
  const sizeSelect = selects.find(element => element.props.options.length === 4 && element.props.options.every(option => ['mini', 'small', 'default', 'large'].includes(option.value)))
  assert.ok(sizeSelect, 'built-in gauges expose the size select')
  assert.equal(sizeSelect.props.value, 'large')
  assert.notEqual(sizeSelect.props.disabled, true, 'the built-in gauge size remains editable')
  const editors = collect(tree, element => element.type === ScriptEditor)
  assert.equal(editors.length, 2)
  assert.equal(editors[0].props.readOnly, true, 'the value function is read-only')
  assert.notEqual(editors[1].props.readOnly, true, 'the color function stays editable')
})

test('saving a built-in gauge sends its size in the built-in update payload', async () => {
  const builtinGaugeDef = {
    id: 'sys-memory-usage', label: 'Memory usage', platform: 'system',
    script: 'async function (ctx) { return await ctx.system.memoryUsage }',
    display: { type: 'gauge', size: 'large' }, locked: true,
  }
  const calls = []
  const captureStore = {
    ...store,
    async call(endpoint, payload) { calls.push([endpoint, payload]); return {} },
    async loadDefinitions() {},
    async refreshMetrics() {},
    async loadSnapshot() {},
  }
  const tree = MetaModal({
    ctx, store: captureStore, t, active: 'en',
    definitions: { ...definitions, defs: [...definitions.defs, builtinGaugeDef] },
    def: builtinGaugeDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const footer = expandLayout(tree.props.footer)
  const save = collect(footer, element => texts(element).join('') === 'Save' && typeof element.props?.onClick === 'function')[0]
  assert.ok(save, 'the metadata dialog exposes its Save button')
  await save.props.onClick()
  const update = calls.find(([endpoint]) => endpoint === 'update')
  assert.ok(update, 'saving a built-in gauge calls the update endpoint')
  assert.equal(update[1].id, 'sys-memory-usage')
  assert.deepEqual(update[1].def.display, { size: 'large' })
  assert.equal(Object.prototype.hasOwnProperty.call(update[1].def, 'label'), false, 'other built-in fields are not sent for editing')
  assert.equal(typeof update[1].def.colorScript, 'string')
})

test('the metadata page keeps built-in rows out of the user list', () => {
  const defs = [
    { id: 'mine', label: 'Mine item', preset: 'deepseek', interface: 'account-balance' },
    { id: 'sys-clock', label: 'Built-in time', locked: true, preset: 'system', interface: 'clock' },
  ]
  const page = MetricsPage({
    ctx, store, definitions: { ...definitions, defs }, state, t, active: 'en',
    intent: null, onIntentHandled: noop, error: null, onError: noop,
  })
  const pageText = texts(expandLayout(page)).join(' ')
  assert.match(pageText, /Built-in/)
  assert.match(pageText, /Mine item/)
  assert.doesNotMatch(pageText, /Built-in time/, 'the catalog stays collapsed by default')
})

test('the card editor groups metadata by origin', () => {
  const defs = [
    { id: 'm1', label: 'Metric', preset: 'deepseek', interface: 'account-balance' },
    { id: 'sys-clock', label: 'Time', locked: true, preset: 'system', interface: 'clock' },
  ]
  const tree = CardModal({
    ctx, store, definitions: { ...definitions, defs }, state, t, active: 'en',
    card, onClose: noop, onSaved: noop, onError: noop,
  })
  const expanded = expandLayout(tree)
  const labels = collect(expanded, element => typeof element.props?.label === 'string').map(element => element.props.label)
  assert.ok(labels.includes('Built-in'), 'built-in options are grouped')
  assert.ok(labels.includes('Mine'), 'user options are grouped')
  const picker = collect(expanded, element => element.props?.showSearch === true)[0]
  assert.ok(picker, 'the metadata picker searches')
  assert.equal(picker.props.notFoundContent, 'No matching metadata')
})

test('the metadata editor edits a script and never shows request or extraction fields', () => {
  const weatherDef = { id: 'w1', label: 'Weather', platform: 'dsh', script: 'async function (ctx) { return await ctx.util.md5("Shanghai") }', display: { type: 'text' } }
  const shapedTree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: { ...definitions, defs: [weatherDef] },
    def: weatherDef, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const shapedText = texts(expandLayout(shapedTree)).join(' ')
  const editor = collect(shapedTree, element => element.type === ScriptEditor)[0]
  assert.match(editor.props.value, /ctx\.util\.md5\("Shanghai"/, 'the value function is editable')
  assert.doesNotMatch(shapedText, /Value path/)
  assert.doesNotMatch(shapedText, /Derivation/)
  assert.doesNotMatch(shapedText, /Signing scheme/)
  assert.doesNotMatch(shapedText, /Method/)
})

test('display form labels are localized and no data-kind control is shown', () => {
  const tree = MetaModal({
    ctx, store, t: makeT('zh'), active: 'zh', definitions, def: definitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const selects = collect(tree, element => Array.isArray(element.props?.options))
  const display = selects.find(element => element.props.options.some(option => option.value === 'badge'))
  assert.equal(selects.some(element => element.props.options.some(option => option.value === 'currency')), false)
    assert.equal(display.props.options.find(option => option.value === 'text').label, '文本')
  assert.equal(display.props.options.find(option => option.value === 'badge').label, '徽章')
  assert.equal(display.props.options.find(option => option.value === 'gauge').label, '仪表盘')
  assert.equal(display.props.options.length, 5)
  const enTree = MetaModal({
    ctx, store, t: makeT('en'), active: 'en', definitions, def: definitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const enDisplay = collect(enTree, element => Array.isArray(element.props?.options))
    .find(element => element.props.options.some(option => option.value === 'gauge'))
  assert.equal(enDisplay.props.options.find(option => option.value === 'gauge').label, 'Gauge')
  assert.equal(enDisplay.props.options.length, 5)
})

test('the platforms page makes the create action and the read-only rule visible', () => {
  const page = PlatformsPage({ ctx, store, definitions, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const create = collect(page, element => element.type === Button && texts(element).join('') === '+ New platform')
  assert.equal(create.length, 1, 'a create action sits under the built-in list')
  assert.match(texts(page).join(' '), /read-only/i)
})

const arkPlatform = {
  id: 'ark',
  label: '火山方舟',
  status: 'missing-credentials',
  builtin: false,
  params: [
    { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
    { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: '' },
    { key: 'secretAccessKey', label: 'SecretAccessKey', type: 'secret', ref: 'IC_ARK' },
  ],
}

const arkDefinitions = { ...definitions, defs: [], platforms: [arkPlatform] }
const arkFunctions = [...definitions.functions, {
  id: 'arkUsage', kind: 'host', label: 'Coding Plan usage', volatile: false,
  inputs: [
    { name: 'window', label: 'Window', type: 'select', options: ['session', 'weekly', 'monthly'], default: 'session' },
    { name: 'measure', label: 'Measure', type: 'select', options: ['used', 'remaining'], default: 'used' },
  ],
  output: { type: 'record', fields: [{ name: 'value', type: 'number' }, { name: 'limit', type: 'number' }, { name: 'resetsAt', type: 'time' }] },
}]

test('the platform editor edits parameters, never a connection', () => {
  const tree = PlatformModal({
    ctx, store, t, active: 'en', definitions: arkDefinitions, platform: arkPlatform,
    readOnly: false, onClose: noop, onSaved: noop, onError: noop,
  })
  const text = texts(expandLayout(tree)).join(' ')
  assert.match(text, /Platform parameters/)
  assert.match(text, /Add parameter/)
  const values = collect(expandLayout(tree), element => typeof element.props?.value === 'string').map(element => element.props.value)
  assert.ok(values.includes('region'), 'the Region key is editable')
  assert.ok(values.includes('Region'), 'the Region label is editable')
  assert.ok(values.includes('SecretAccessKey'), 'the secret parameter label is editable')
  assert.doesNotMatch(text, /Base URL/)
  assert.doesNotMatch(text, /Authentication/)
  assert.doesNotMatch(text, /Platform type/)
})

test('the metadata editor renders a script-valued Ark item without legacy controls', () => {
  const def = {
    id: 'ark-session', label: '5 hours', platform: 'ark',
    script: 'async function (ctx) { const usage = await ctx.integration.ark.codingPlanUsage("session", "used"); return usage.value / usage.limit }',
    display: { type: 'bar' },
  }
  const tree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: { ...definitions, defs: [def], platforms: [arkPlatform], functions: arkFunctions },
    def, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const expanded = expandLayout(tree)
  const text = texts(expanded).join(' ')
  const editor = collect(tree, element => element.type === ScriptEditor)[0]
  assert.match(editor.props.value, /ctx\.integration\.ark\.codingPlanUsage\("session"/, 'the value function is editable')
  assert.doesNotMatch(text, /Show countdown/)
  assert.doesNotMatch(text, /Value path/)
  assert.doesNotMatch(text, /Method/)
  assert.doesNotMatch(text, /Path/)
  assert.doesNotMatch(text, /Query \(JSON\)/)
  assert.doesNotMatch(text, /Body \(JSON\)/)
})

test('a new metadata item does not claim its platform is missing before one is picked', () => {
  const tree = MetaModal({
    ctx, store, t, active: 'en', definitions, def: null,
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const text = texts(expandLayout(tree)).join(' ')
  assert.doesNotMatch(text, /Platform is missing/)
})

test('a script editor exposes a labelled host and wires the format action', async () => {
  let requested = ''
  const source = 'async function (ctx) { return 1 }'
  const tree = ScriptEditor({ value: source, onChange: noop, model: { functions: [], platforms: [], scriptApi: {} }, label: 'Value function', t: key => key, onFormat: async value => { requested = value; return value } })
  const host = collect(tree, element => element.props?.['data-script-editor'] !== undefined)[0]
  assert.ok(host)
  const formatButton = collect(tree, element => element.type === 'button' && element.props?.title === 'formatScript')[0]
  assert.ok(formatButton, 'the editor offers a format action when a formatter is wired')
  formatButton.props.onClick()
  await Promise.resolve()
  assert.equal(requested, source)
})

test('the script editor does not render runtime labels or permission warnings', () => {
  const model = { functions: [], platforms: [], scriptApi: {} }
  const node = ScriptEditor({
    value: 'async function (ctx, node) { return 1 }',
    onChange: noop, model, label: 'Value function', t, onFormat: async value => value,
  })
  const labelText = texts(node).join(' ')
  assert.doesNotMatch(labelText, /QuickJS|Node\.js|permission warning/i)
  assert.equal(collect(node, element => element.type === 'button').length, 1)
})

test('an unconfigured metric explains its reason without a link', () => {
  const tree = MetricValue({
    metric: {
      ...metric, status: 'unconfigured', reason: 'signed-out',
    },
    inline: false, t, now, card,
  })
  assert.match(texts(tree).join(' '), /Sign in to read/)
  assert.equal(collect(tree, element => element.type === 'a').length, 0)
})

test('an Ark credential failure renders the check hint, not a generic unavailable', () => {
  const tree = MetricValue({
    metric: { ...metric, status: 'error', error: { code: 'ark-signature', message: 'mismatch' } },
    inline: false, t, now, card,
  })
  const text = texts(tree).join(' ')
  assert.match(text, /Check the AK\/SK and Ark read permission/)
  assert.doesNotMatch(text, /Unavailable/)
  assert.equal(collect(tree, element => element.type === 'span')[0].props.title, 'mismatch')
})
