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
const { MetricValue, MetricRow } = await import('../src/client/components/Metric/index.tsx')
const { CardView } = await import('../src/client/components/CardView/index.tsx')
const { Stack } = await import('../src/client/components/Stack/index.tsx')
const { SlotStrip, SlotEntry } = await import('../src/client/components/SlotStrip/index.tsx')
const { CardPopover } = await import('../src/client/components/CardPopover/index.tsx')
const { InfoPanel } = await import('../src/client/components/InfoPanel/index.tsx')
const { DockEntry } = await import('../src/client/components/DockEntry/index.tsx')
const { MetricsPage } = await import('../src/client/pages/MetricsPage/index.tsx')
const { CardsPage } = await import('../src/client/pages/CardsPage/index.tsx')
const { SettingsPage } = await import('../src/client/pages/SettingsPage/index.tsx')
const { BuilderSection } = await import('../src/client/pages/BuilderPage/index.tsx')
const { PanelPage } = await import('../src/client/pages/PanelPage/index.tsx')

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
  id: 'c1', zone: 'top-right', metrics: ['m1'], layout: 'rows', label: 'Card',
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
  settings: { refreshMinIntervalMs: 180000, timeoutMs: 8000, allowHttp: false },
  secretRefs: [],
  dataDir: { path: '/tmp/info-card', source: 'test' },
  corrupt: { metrics: null, layout: null },
}
const layout = { version: 1, revision: 1, zones: { 'top-right': { offsetX: 16, offsetY: 16 } }, cards: [card] }
const snapshot = { metrics: [metric], sources: [], revision: 1, generatedAt: now }
const state = {
  snapshot, layout, definitions, revision: 1, banner: null, announcement: '', dragging: null,
  ready: true, slotLive: { 'shell.bottom': true, 'conversation.input.dock': true, 'conversation.composer.dock': true, 'sidebar.footer.action': true }, drag: null,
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
    MetricsPage({ ctx, store, definitions, state, active: 'zh', t, intent: null, onIntentHandled: noop, error: null, onError: noop }),
    CardsPage({ store, definitions, state, t, intent: null, onIntentHandled: noop, onNavigate: noop }),
    SettingsPage({ store, definitions, state, t, setFormError: noop }),
  ]
  for (const tree of pages) assert.equal(typeof tree, 'object')
})

test('every card runtime component executes without throwing', () => {
  const trees = [
    MetricValue({ metric, inline: false, t, now, card }),
    MetricRow({ metric, card, inline: false, index: 0, metricsLength: 1, t, now }),
    CardView({
      card, metrics: [metric], store, t, now, index: 0, count: 1, zone: 'top-right',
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