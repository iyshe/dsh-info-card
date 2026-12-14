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
      return { url: new URL('./arco-stub.mjs', import.meta.url).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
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
const { CardView, CardMenu, CardRefreshButton } = await import('../src/client/components/CardView/index.tsx')
const { CardModal, IconButton } = await import('../src/client/components/CardModal/index.tsx')
const { MetaModal } = await import('../src/client/components/MetaModal/index.tsx')
const { PlatformModal } = await import('../src/client/components/PlatformModal/index.tsx')
const { MetadataSelect } = await import('../src/client/components/MetadataSelect/index.tsx')
const { ReferenceInput } = await import('../src/client/components/ReferenceInput/index.tsx')
const { DIALOG_CLASS, DialogSection, FieldGrid, Field, DialogFooter } = await import('../src/client/components/DialogSection/index.tsx')
const { CardPreview } = await import('../src/client/components/CardPreview/index.tsx')
const { Stack } = await import('../src/client/components/Stack/index.tsx')
const { SlotStrip, SlotEntry } = await import('../src/client/components/SlotStrip/index.tsx')
const { CardPopover } = await import('../src/client/components/CardPopover/index.tsx')
const { InfoPanel, CardEditorHost } = await import('../src/client/components/InfoPanel/index.tsx')
const { DockEntry } = await import('../src/client/components/DockEntry/index.tsx')
const { MetricsPage, BuiltinGroup } = await import('../src/client/pages/MetricsPage/index.tsx')
const { CardsPage } = await import('../src/client/pages/CardsPage/index.tsx')
const { PlatformsPage } = await import('../src/client/pages/PlatformsPage/index.tsx')
const { SettingsPage } = await import('../src/client/pages/SettingsPage/index.tsx')
const { BuilderSection } = await import('../src/client/pages/BuilderPage/index.tsx')
const { PanelPage } = await import('../src/client/pages/PanelPage/index.tsx')
const { CardTile } = await import('../src/client/pages/CardsPage/index.tsx')
const { SegmentedTabs, RowMenu, StateDot, nextTabKey } = await import('../src/client/components/PageParts/index.tsx')
const { PLACEMENT_PRESETS, resolveCardBox } = await import('../src/client/app/placement-presets.ts')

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
  else if (node !== null && typeof node === 'object') texts(node.props?.children, out)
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
const LAYOUT = new Set([DialogSection, FieldGrid, Field, DialogFooter, CellRow, MetricCell, BuiltinGroup, MetadataSelect, ReferenceInput])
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
  id: 'm1', label: 'Metric', status: 'ok', kind: 'text', text: '42',
  display: { type: 'text' }, format: { kind: 'text' }, fetchedAt: now,
}
const card = {
  id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'm1' }] }], label: 'Card',
  width: { unit: 'auto', value: 240 }, align: { horizontal: 'left', vertical: 'top' },
  colors: { background: '#112233', text: '#ffffff' }, hidden: false,
  anchor: { kind: 'floating', zone: 'top-right' },
}
const definitions = {
  defs: [{ id: 'm1', label: 'Metric', preset: 'deepseek', interface: 'account-balance', format: { kind: 'currency' }, display: { type: 'text' }, extract: { value: '$' } }],
  presets: [{
    id: 'deepseek', label: { en: 'DeepSeek', zh: 'DeepSeek' }, status: 'ready',
    interfaces: [{ id: 'account-balance', label: { en: 'Balance', zh: '余额' }, capability: 'balance', status: 'ready', fields: [] }],
  }],
  platforms: [{
    id: 'deepseek', label: { en: 'DeepSeek', zh: 'DeepSeek' }, status: 'signed-in', builtin: true,
    interfaces: [{ id: 'account-balance', label: { en: 'Balance', zh: '余额' }, capability: 'balance', status: 'ready', fields: [{ id: 'includeBonus', label: { en: 'Bonus', zh: '赠送' }, type: 'boolean' }] }],
  }],
  settings: { timeoutMs: 8000, allowHttp: false },
  secretRefs: [],
  dataDir: { path: '/tmp/info-card', source: 'test' },
  corrupt: { metrics: null, layout: null },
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
    { ...metric, status: 'link', link: { url: 'https://example.test/' } },
    { ...metric, display: { type: 'bar', options: { showRemaining: true, showReset: true } }, percent: 62, value: 62, limit: 100, resetsAt: now + 60_000 },
    { ...metric, display: { type: 'badge' }, percent: 90 },
    { ...metric, display: { type: 'switch' }, value: true },
    { ...metric, display: { type: 'unknown' } },
    { ...metric, format: { live: 'time' } },
  ]
  for (const variant of variants) {
    assert.equal(typeof MetricValue({ metric: variant, inline: false, t, now, card }), 'object')
  }
})

test('prose values expose their data semantics for the interface font', () => {
  const prose = MetricValue({ metric, inline: false, t, now, card })
  const proseValue = collect(prose, element => element.props?.className === 'value' && element.props['data-kind'] !== undefined)[0]
  assert.equal(proseValue.props['data-kind'], 'text')
  const numeric = MetricValue({ metric: { ...metric, kind: 'currency', text: '¥12.40' }, inline: false, t, now, card })
  const numericValue = collect(numeric, element => element.props?.className === 'value')[0]
  assert.equal(numericValue.props['data-kind'], 'currency')
})

test('the page frame is the host column, not a full-width panel', () => {
  const tree = PanelPage({ ctx, store })
  const classes = collect(tree, element => typeof element.props?.className === 'string')
    .map(element => element.props.className)
  assert.ok(classes.includes('page'), 'page frame class')
  assert.ok(classes.includes('scroll'), 'scrolling column class')
  assert.ok(classes.includes('col'), 'readable column class')
  assert.ok(!classes.some(name => name.includes('panel')), 'no bordered panel wrapper')
})

test('the page head carries one title and one tab-specific primary action', () => {
  const previous = state.tab
  try {
    state.tab = 'metrics'
    const metricsTree = BuilderSection({ ctx, store })
    const headings = collect(metricsTree, element => element.type === 'h2')
    assert.equal(headings.length, 1, 'exactly one page title')
    assert.equal(texts(headings[0]).join(''), 'Info card')
    const metricLabels = collect(metricsTree, element => element.type === 'button').map(element => texts(element).join(''))
    assert.ok(metricLabels.includes('+ New metadata item'), 'metadata primary action')
    assert.ok(!metricLabels.includes('+ New card'), 'cards action stays on the cards tab')
    const tabs = collect(metricsTree, element => element.type === SegmentedTabs)[0].props.tabs
    assert.deepEqual(tabs.map(tab => tab.key), ['platforms', 'metrics', 'cards', 'general'])
    assert.deepEqual(tabs.map(tab => tab.count), [1, 1, 1, undefined])

    state.tab = 'platforms'
    const platformLabels = collect(BuilderSection({ ctx, store }), element => element.type === 'button').map(element => texts(element).join(''))
    assert.ok(platformLabels.includes('+ New platform'), 'platforms primary action')
    assert.ok(!platformLabels.includes('+ New metadata item'))

    state.tab = 'metrics'

    state.tab = 'cards'
    const cardLabels = collect(BuilderSection({ ctx, store }), element => element.type === 'button').map(element => texts(element).join(''))
    assert.ok(cardLabels.includes('+ New card'), 'cards primary action')
    assert.ok(!cardLabels.includes('+ New metadata item'))

    state.tab = 'general'
    const settingsLabels = collect(BuilderSection({ ctx, store }), element => element.type === 'button').map(element => texts(element).join(''))
    assert.ok(!settingsLabels.some(label => label.startsWith('+ ')), 'settings has no create action')
  } finally {
    state.tab = previous
  }
})

test('the page head offers a forced refresh', () => {
  const calls = []
  const refreshStore = { ...store, refresh: force => calls.push(force) }
  const tree = BuilderSection({ ctx, store: refreshStore })
  const button = collect(tree, element => element.type === 'button' && texts(element).join('') === 'Refresh')[0]
  assert.ok(button, 'refresh action exists')
  button.props.onClick()
  assert.deepEqual(calls, [true], 'the action asks for a forced refresh')
})

test('the metadata editor owns the refresh interval and renders interface fields', () => {
  const normal = MetaModal({
    ctx, store, t, active: 'en', definitions, def: definitions.defs[0], onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const normalText = texts(expandLayout(normal)).join(' ')
  assert.match(normalText, /Refresh interval \(s\)/)
  assert.match(normalText, /Bonus/, 'declared interface fields render')
  const live = MetaModal({
    ctx, store, t, active: 'en', definitions,
    def: { ...definitions.defs[0], format: { kind: 'text', live: 'time' } },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.doesNotMatch(texts(expandLayout(live)).join(' '), /Refresh interval/)
  const missing = MetaModal({
    ctx, store, t, active: 'en', definitions,
    def: { ...definitions.defs[0], preset: 'gone' },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.match(texts(expandLayout(missing)).join(' '), /Platform is missing/)
})

test('the platform editor shows connection, authentication and parameters', () => {
  const created = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: null, readOnly: false, onClose: noop, onSaved: noop, onError: noop,
  })
  const createdModal = collect(created, element => typeof element.props?.title === 'string')[0]
  assert.match(createdModal.props.title, /New platform/)
  assert.equal(createdModal.props.className, DIALOG_CLASS, 'the modal root carries the bounded dialog class')
  const createdText = texts(expandLayout(created)).join(' ')
  assert.match(createdText, /Base URL/)
  assert.match(createdText, /Authentication/)
  assert.match(createdText, /Platform parameters/)
  assert.doesNotMatch(createdText, /Add interface/, 'interfaces moved to their own dialog')

  const builtin = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: definitions.platforms[0], readOnly: true, onClose: noop, onSaved: noop, onError: noop,
  })
  const builtinText = texts(expandLayout(builtin)).join(' ')
  assert.match(builtinText, /Built-in platforms are read-only/)
  assert.match(builtinText, /Metric/, 'the detail lists the metadata that reference this platform')
  assert.match(builtinText, /Balance/, 'each item shows its interface label')
})

test('the metadata detail lists items without exposing an interface manager', () => {
  const builtin = PlatformModal({
    ctx, store, t, active: 'en', definitions, platform: definitions.platforms[0], readOnly: true, onClose: noop, onSaved: noop, onError: noop,
  })
  const text = texts(expandLayout(builtin)).join(' ')
  assert.match(text, /Metric/)
  assert.doesNotMatch(text, /Add interface/)
})

test('the segmented tabs expose roles, counts and arrow-key order', () => {
  const bar = SegmentedTabs({
    label: 'Tabs',
    tabs: [
      { key: 'metrics', label: 'Metadata', count: 1 },
      { key: 'cards', label: 'Cards', count: 2 },
    ],
    value: 'metrics',
    onChange: noop,
  })
  const list = collect(bar, element => element.props?.role === 'tablist')
  assert.equal(list.length, 1)
  assert.equal(list[0].props['aria-label'], 'Tabs')
  const tabs = collect(bar, element => element.props?.role === 'tab')
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].props['aria-selected'], true)
  assert.equal(tabs[0].props.tabIndex, 0)
  assert.equal(tabs[1].props['aria-selected'], false)
  assert.equal(tabs[1].props.tabIndex, -1)
  assert.equal(tabs[0].props['aria-controls'], 'dsh-ip-pane-metrics')
  assert.equal(tabs[1].props['aria-controls'], 'dsh-ip-pane-cards')
  assert.ok(texts(tabs[1]).includes('2'), 'tab count is rendered')
  assert.equal(nextTabKey(['metrics', 'cards'], 'cards', 1), 'metrics')
  assert.equal(nextTabKey(['metrics', 'cards'], 'metrics', -1), 'cards')
  assert.equal(nextTabKey([], 'metrics', 1), 'metrics')
})

test('metadata rows carry status, interface and a keyboard-activatable row button', () => {
  const page = MetricsPage({ ctx, store, definitions, state, active: 'en', t, intent: null, onIntentHandled: noop, error: null, onError: noop })
  const rows = collect(page, element => element.type === 'li')
  assert.equal(rows.length, 1)
  const rowText = texts(rows[0]).join(' ')
  assert.match(rowText, /Metric/, 'row title')
  assert.match(rowText, /DeepSeek · Balance/, 'platform and interface labels, not raw ids')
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

test('metadata rows show the reference count and the delete confirmation names it', () => {
  const withRefs = { ...definitions, references: { m1: 2 } }
  const page = MetricsPage({
    ctx, store, definitions: withRefs, state, active: 'en', t, intent: null, onIntentHandled: noop, error: null, onError: noop,
  })
  assert.match(texts(page).join(' '), /2 refs/)
  const menu = collect(page, element => Array.isArray(element.props?.items))[0]
  const remove = menu.props.items.find(item => item.key === 'remove')
  assert.match(remove.confirm.content, /Referenced by: 2/)
})

test('row menus start closed with menu semantics', () => {
  const menu = RowMenu({ label: 'More actions', t, items: [{ key: 'edit', label: 'Edit', onSelect: noop }] })
  const trigger = collect(menu, element => element.type === 'button')[0]
  assert.equal(trigger.props['aria-haspopup'], 'menu')
  assert.equal(trigger.props['aria-expanded'], false)
  assert.equal(trigger.props['aria-label'], 'More actions')
  assert.equal(collect(menu, element => element.props?.role === 'menu').length, 0)
})

test('the attention filter narrows the list and can be cleared from the empty state', () => {
  const errorSnapshot = { ...snapshot, metrics: [{ ...metric, status: 'error' }] }
  const filtered = MetricsPage({
    ctx, store, definitions, state: { ...state, snapshot: errorSnapshot }, active: 'en', t,
    intent: null, onIntentHandled: noop, error: null, onError: noop, attentionOnly: true,
  })
  assert.equal(collect(filtered, element => element.type === 'li').length, 1, 'failing item stays')
  assert.match(texts(filtered, []).join(' '), /Fetch failed/)

  const none = MetricsPage({
    ctx, store, definitions, state, active: 'en', t,
    intent: null, onIntentHandled: noop, error: null, onError: noop, attentionOnly: true,
  })
  assert.equal(collect(none, element => element.type === 'li').length, 0)
  assert.match(texts(none).join(' '), /Nothing needs attention/)
  assert.equal(collect(none, element => element.type === 'button' && texts(element).join('') === 'Show all').length, 1)
})

test('an empty metadata library offers the create action', () => {
  const blank = { ...definitions, defs: [] }
  const page = MetricsPage({ ctx, store, definitions: blank, state, active: 'en', t, intent: null, onIntentHandled: noop, error: null, onError: noop })
  assert.match(texts(page).join(' '), /No metadata yet/)
  assert.equal(collect(page, element => element.type === 'button' && texts(element).join('') === '+ New metadata item').length, 1)
})

test('the platforms page lists built-ins read-only and offers the create action', () => {
  const page = PlatformsPage({ ctx, store, definitions, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const rows = collect(page, element => element.type === 'li')
  assert.equal(rows.length, 1)
  const rowText = texts(rows[0]).join(' ')
  assert.match(rowText, /DeepSeek/)
  assert.match(rowText, /Built-in/)
  assert.match(rowText, /1 metadata items/, 'the row shows how many metadata items use the platform')
  assert.match(rowText, /Signed in/)
  assert.equal(collect(rows[0], element => element.type === RowMenu).length, 0, 'built-in rows have no actions')

  const empty = PlatformsPage({ ctx, store, definitions: { ...definitions, platforms: [] }, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  assert.match(texts(empty).join(' '), /No platforms yet/)
  assert.equal(collect(empty, element => element.type === 'button' && texts(element).join('') === '+ New platform').length, 1)
})

test('a user platform row offers edit and remove', () => {
  const user = { ...definitions.platforms[0], id: 'openrouter', label: { en: 'OpenRouter', zh: 'OpenRouter' }, builtin: false, status: 'ready' }
  const page = PlatformsPage({ ctx, store, definitions: { ...definitions, platforms: [user] }, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const row = collect(page, element => element.type === 'li')[0]
  assert.equal(collect(row, element => element.type === RowMenu).length, 1)
})

test('card tiles show only the live card and its always-visible actions', () => {
  const page = CardsPage({ store, definitions, state, t, intent: null, onIntentHandled: noop, onNavigate: noop })
  const tiles = collect(page, element => element.type === CardTile)
  assert.equal(tiles.length, 1)
  const tile = CardTile(tiles[0].props)
  assert.equal(collect(tile, element => element.type?.name === 'LivePreview').length, 1, 'the preview is the tile content')
  assert.equal(collect(tile, element => element.props?.['data-actions'] === 'hover').length, 0, 'actions are not hover-gated')
  assert.equal(collect(tile, element => element.type === 'button').length, 2, 'edit and remove')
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
  assert.equal(collect(page, element => element.type === 'button' && texts(element).join('') === '+ New card').length, 1)
})

test('settings split into policy and configuration, and save starts disabled', () => {
  const page = SettingsPage({ store, definitions, state, t, setFormError: noop })
  const headings = collect(page, element => element.type === 'h3').map(element => texts(element).join(''))
  assert.deepEqual(headings, ['Refresh policy', 'Configuration'])
  assert.match(texts(page).join(' '), /\/tmp\/info-card/)
  const save = collect(page, element => element.type === 'button' && texts(element).join('') === 'Save')[0]
  assert.equal(save.props.disabled, true, 'no unsaved change means no save')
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

  const live = { ...metric, format: { kind: 'text', live: 'time' }, text: '12:00' }
  const liveTree = CardView({
    card, metrics: [live], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  assert.equal(collect(liveTree, element => element.type === CardRefreshButton).length, 0, 'a live-only card has nothing to fetch')

  const link = { ...metric, status: 'link', link: { url: 'https://example.test/' } }
  const linkTree = CardView({
    card, metrics: [link], box: resolveCardBox(card, PLACEMENT_PRESETS['top-right']), store, t, now, index: 0, count: 1,
    onMove: noop, onDelete: noop, onEdit: noop, onDragStart: noop,
  })
  assert.equal(collect(linkTree, element => element.type === CardRefreshButton).length, 0, 'a link-only card has nothing to fetch')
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

test('a direction tints the readout with the host semantic tokens', () => {
  const colorOf = variant => {
    const tree = MetricValue({ metric: variant, inline: false, t, now, card })
    const styled = collect(tree, element => typeof element.props?.style?.color === 'string')
    return styled[0]?.props.style.color
  }
  assert.equal(colorOf({ ...metric, direction: 'up' }), 'var(--dsw-alias-state-error-primary)')
  assert.equal(colorOf({ ...metric, direction: 'down' }), 'var(--dsw-alias-state-success-primary)')
  assert.equal(colorOf({ ...metric, direction: 'flat' }), 'var(--dsw-alias-label-secondary)')
  assert.equal(colorOf(metric), undefined, 'no direction keeps the default styling')
  const badge = colorOf({ ...metric, direction: 'up', display: { type: 'badge' }, percent: 90 })
  assert.equal(badge, 'var(--dsw-alias-state-error-primary)')
})

test('built-in metadata is a read-only group that opens on demand', () => {
  const defs = [{ id: 'sys-clock', label: 'Time', locked: true, preset: 'system', interface: 'clock' }]
  const renderRow = def => ({ type: 'li', props: { 'data-row': def.id }, children: [] })
  const collapsed = BuiltinGroup({ defs, attention: 0, open: false, onToggle: noop, t, renderRow })
  const collapsedText = texts(collapsed).join(' ')
  assert.match(collapsedText, /Built-in/)
  assert.match(collapsedText, /Read-only/)
  assert.doesNotMatch(collapsedText, /Time/, 'a collapsed group hides its rows')

  const expanded = BuiltinGroup({ defs, attention: 1, open: true, onToggle: noop, t, renderRow })
  assert.equal(collect(expanded, element => element.props?.['data-row'] === 'sys-clock').length, 1)
  assert.match(texts(expanded).join(' '), /1 need attention/)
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

test('the metadata editor hides the extraction controls for a shaped interface', () => {
  const shapedPlatform = {
    id: 'wttr', label: { en: 'wttr.in', zh: 'wttr.in' }, status: 'ready', builtin: true,
    interfaces: [{
      id: 'current-temp', label: { en: 'Current temperature', zh: '当前温度' }, capability: 'weather',
      status: 'ready', shaped: true, fields: [{ id: 'city', label: { en: 'City', zh: '城市' }, type: 'text' }],
    }],
  }
  const shapedDefinitions = {
    ...definitions,
    defs: [{
      id: 'm1', label: 'Weather', preset: 'wttr', interface: 'current-temp', fields: { city: 'Shanghai' },
      format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
    }],
    platforms: [shapedPlatform],
    presets: [shapedPlatform],
  }
  const shapedTree = MetaModal({
    ctx, store, t, active: 'en', definitions: shapedDefinitions, def: shapedDefinitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const shapedText = texts(expandLayout(shapedTree)).join(' ')
  assert.match(shapedText, /City/, 'the interface field still renders')
  assert.doesNotMatch(shapedText, /Value path/)
  assert.doesNotMatch(shapedText, /Derivation/)

  const plainTree = MetaModal({
    ctx, store, t, active: 'en', definitions, def: definitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.match(texts(expandLayout(plainTree)).join(' '), /Value path/)
})

test('the metadata editor configures and reports a field reference', () => {
  const wttrPlatform = {
    id: 'wttr', label: { en: 'wttr.in', zh: 'wttr.in' }, status: 'ready', builtin: true,
    interfaces: [{
      id: 'current-temp', label: { en: 'Current temperature', zh: '当前温度' }, capability: 'weather',
      status: 'ready', shaped: true, fields: [{ id: 'city', label: { en: 'City', zh: '城市' }, type: 'text' }],
    }],
  }
  const systemPlatform = {
    id: 'system', label: { en: 'System', zh: '系统' }, status: 'ready', builtin: true,
    interfaces: [{ id: 'location', label: { en: 'Location', zh: '位置' }, capability: 'local', status: 'ready', shaped: true, fields: [] }],
  }
  const locationDef = {
    id: 'sys-location', label: 'Location', locked: true, preset: 'system', interface: 'location',
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const weatherDef = {
    id: 'weather', label: 'Weather', preset: 'wttr', interface: 'current-temp', fields: { city: { ref: 'sys-location' } },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const refDefinitions = {
    ...definitions,
    defs: [locationDef, weatherDef],
    platforms: [systemPlatform, wttrPlatform],
    presets: [systemPlatform, wttrPlatform],
  }
  const refState = {
    ...state,
    snapshot: {
      ...snapshot,
      metrics: [
        metric,
        { id: 'sys-location', label: 'Location', status: 'ok', kind: 'text', text: 'Shanghai', fetchedAt: now },
      ],
    },
  }
  const tree = MetaModal({
    ctx, store, t, active: 'en', definitions: refDefinitions, state: refState, def: weatherDef,
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const expanded = expandLayout(tree)
  const text = texts(expanded).join(' ')
  assert.match(text, /Current value: Shanghai/)
  assert.doesNotMatch(text, /Reference another metadata item/)
  const combo = collect(expanded, element => element.props?.allowClear === true && typeof element.props?.onSelect === 'function')[0]
  assert.ok(combo, 'the reference field is a combobox')
  assert.equal(combo.props.value, 'Location', 'the selected reference shows the donor label')
  assert.match(combo.props.placeholder, /pick metadata/)

  const broken = MetaModal({
    ctx, store, t, active: 'en', definitions: refDefinitions, state: refState,
    def: { ...weatherDef, fields: { city: { ref: 'gone' } } },
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  assert.match(texts(expandLayout(broken)).join(' '), /Reference is missing/)
})

test('data kind and display options use localized labels', () => {
  const tree = MetaModal({
    ctx, store, t: makeT('zh'), active: 'zh', definitions, def: definitions.defs[0],
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const selects = collect(tree, element => Array.isArray(element.props?.options))
  const kind = selects.find(element => element.props.options.some(option => option.value === 'currency'))
  const display = selects.find(element => element.props.options.some(option => option.value === 'badge'))
  assert.equal(kind.props.options.find(option => option.value === 'currency').label, '金额')
  assert.equal(kind.props.options.find(option => option.value === 'text').label, '文本')
  assert.equal(display.props.options.find(option => option.value === 'text').label, '文本')
  assert.equal(display.props.options.find(option => option.value === 'badge').label, '徽章')
})

test('a select field shows localized option labels, not raw field ids', () => {
  const platform = {
    id: 'dsh', label: { en: 'DeepSeek Harness', zh: 'DeepSeek Harness' }, status: 'ready', builtin: true,
    interfaces: [{
      id: 'info', label: { en: 'Runtime', zh: '运行时' }, capability: 'local', status: 'ready', shaped: true,
      fields: [{
        id: 'field', label: { en: 'Field', zh: '字段' }, type: 'select',
        options: ['version', 'uptime'],
        optionLabels: {
          version: { en: 'Version', zh: '版本' },
          uptime: { en: 'Uptime', zh: '运行时长' },
        },
      }],
    }],
  }
  const def = {
    id: 'd1', label: 'DSH', preset: 'dsh', interface: 'info', fields: { field: 'version' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const tree = MetaModal({
    ctx, store, t: makeT('zh'), active: 'zh',
    definitions: { ...definitions, defs: [def], platforms: [platform], presets: [platform] },
    def, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const selects = collect(expandLayout(tree), element => Array.isArray(element.props?.options) && element.props.options.some(option => option.value === 'version'))
  assert.equal(selects.length, 1)
  assert.deepEqual(selects[0].props.options.map(option => option.label), ['版本', '运行时长'])
})

test('the platforms page makes the create action and the read-only rule visible', () => {
  const page = PlatformsPage({ ctx, store, definitions, state, t, active: 'en', intent: null, onIntentHandled: noop, onError: noop })
  const create = collect(page, element => element.type === 'button' && texts(element).join('') === '+ New platform')
  assert.equal(create.length, 1, 'a create action sits under the built-in list')
  assert.match(texts(page).join(' '), /read-only/i)
})

const arkType = {
  id: 'volcengine-ark',
  adapter: 'volcengine-ark',
  label: { en: 'Volcengine Ark', zh: '火山方舟' },
  connection: {
    baseUrl: 'https://open.volcengineapi.com',
    auth: { type: 'secret', secretRefPattern: 'IC_{id}' },
    fields: [
      { id: 'region', label: { en: 'Region', zh: '区域' }, type: 'select', target: 'param', options: ['cn-beijing'], default: 'cn-beijing' },
      { id: 'accessKeyId', label: { en: 'AccessKey ID', zh: 'AccessKey ID' }, type: 'text', target: 'param' },
      { id: 'secretAccessKey', label: { en: 'SecretAccessKey', zh: 'SecretAccessKey' }, type: 'secret', target: 'secret' },
    ],
    fixed: [
      { label: { en: 'Signing', zh: '签名' }, value: 'Volcengine V4' },
      { label: { en: 'Action', zh: '操作' }, value: 'GetCodingPlanUsage' },
      { label: { en: 'Version', zh: '版本' }, value: '2024-01-01' },
    ],
  },
  interfaces: [],
}

const arkPlatform = {
  id: 'ark',
  label: { en: 'Ark', zh: 'Ark' },
  status: 'missing-credentials',
  builtin: false,
  kind: 'adapter',
  adapter: 'volcengine-ark',
  baseUrl: 'https://open.volcengineapi.com',
  auth: { type: 'secret', secretRef: 'IC_ark' },
  params: [
    { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
    { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: 'AKLTexample' },
  ],
  interfaces: [{
    id: 'coding-plan',
    label: { en: 'Coding Plan usage', zh: 'Coding Plan 用量' },
    capability: 'quota',
    status: 'ready',
    shaped: true,
    defaults: { format: { kind: 'percent' }, display: { type: 'bar', options: { showReset: true } } },
    fields: [
      { id: 'window', label: { en: 'Window', zh: '窗口' }, type: 'select', options: ['session', 'weekly', 'monthly'], optionLabels: { session: { en: '5 hours', zh: '5 小时' }, weekly: { en: 'This week', zh: '本周' }, monthly: { en: 'This month', zh: '本月' } } },
      { id: 'measure', label: { en: 'Measure', zh: '度量' }, type: 'select', options: ['used', 'remaining'], optionLabels: { used: { en: 'Used', zh: '已用' }, remaining: { en: 'Remaining', zh: '剩余' } } },
    ],
  }],
}

const arkDefinitions = {
  ...definitions,
  defs: [],
  platforms: [arkPlatform],
  presets: [arkPlatform],
  platformTypes: [arkType],
}

test('the platform editor renders the Ark connection fields and hides the HTTP sections', () => {
  const tree = PlatformModal({
    ctx, store, t, active: 'en', definitions: arkDefinitions, platform: arkPlatform,
    readOnly: false, onClose: noop, onSaved: noop, onError: noop,
  })
  const text = texts(expandLayout(tree)).join(' ')
  assert.match(text, /Volcengine Ark/)
  assert.match(text, /Region/)
  assert.match(text, /AccessKey ID/)
  assert.match(text, /SecretAccessKey/)
  assert.match(text, /Volcengine V4/)
  assert.match(text, /GetCodingPlanUsage/)
  assert.doesNotMatch(text, /Authentication/)
  assert.doesNotMatch(text, /Platform parameters/)
  assert.doesNotMatch(text, /Add parameter/)
})

test('the adapter platform detail reports the credential status and fixed values', () => {
  const tree = PlatformModal({
    ctx, store, t, active: 'en', definitions: arkDefinitions, platform: arkPlatform,
    readOnly: true, onClose: noop, onSaved: noop, onError: noop,
  })
  const text = texts(expandLayout(tree)).join(' ')
  assert.match(text, /Volcengine Ark/)
  assert.match(text, /Credentials not configured/)
  assert.match(text, /Volcengine V4/)
})

test('the metadata editor drives an adapter readout from its declared fields', () => {
  const platform = { ...arkPlatform, interfaces: arkPlatform.interfaces }
  const def = {
    id: 'ark-session', label: '5 hours', preset: 'ark', interface: 'coding-plan',
    fields: { window: 'session', measure: 'used' },
    format: { kind: 'percent' }, display: { type: 'bar', options: { showReset: true } },
    extract: { value: '$' },
  }
  const tree = MetaModal({
    ctx, store, t, active: 'en',
    definitions: { ...definitions, defs: [def], platforms: [platform], presets: [platform] },
    def, onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const expanded = expandLayout(tree)
  const text = texts(expanded).join(' ')
  assert.match(text, /Window/)
  assert.match(text, /Measure/)
  assert.match(text, /Show countdown/)
  assert.doesNotMatch(text, /Limit path/)
  assert.doesNotMatch(text, /Method/)
  assert.doesNotMatch(text, /Path/)
  assert.doesNotMatch(text, /Query \(JSON\)/)
  assert.doesNotMatch(text, /Body \(JSON\)/)
  const selects = collect(expanded, element => Array.isArray(element.props?.options))
  const windowSelect = selects.find(element => element.props.options.some(option => option.value === 'session'))
  assert.deepEqual(windowSelect.props.options.map(option => option.label), ['5 hours', 'This week', 'This month'])
  const measureSelect = selects.find(element => element.props.options.some(option => option.value === 'used'))
  assert.deepEqual(measureSelect.props.options.map(option => option.label), ['Used', 'Remaining'])
})

test('a new metadata item does not claim its platform is missing before one is picked', () => {
  const tree = MetaModal({
    ctx, store, t, active: 'en', definitions, def: null,
    onClose: noop, onSaved: noop, onError: noop, error: null,
  })
  const text = texts(expandLayout(tree)).join(' ')
  assert.doesNotMatch(text, /Platform is missing/)
})

test('an unconfigured metric explains its reason and keeps the usage entry', () => {
  const tree = MetricValue({
    metric: {
      ...metric, status: 'unconfigured', reason: 'signed-out',
      link: { url: 'https://platform.deepseek.com/usage' },
    },
    inline: false, t, now, card,
  })
  assert.match(texts(tree).join(' '), /Sign in to read/)
  const link = collect(tree, element => element.type === 'a')[0]
  assert.equal(link.props.href, 'https://platform.deepseek.com/usage')
  assert.match(texts(link).join(' '), /Usage page/)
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
