/** Per-card label rail: widest label wins, shared by every label in that card. */
import test from 'node:test'
import assert from 'assert/strict'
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
    if (url.endsWith('.css')) return { format: 'module', source: 'export default ""', shortCircuit: true }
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

const { labelRailWidth, labelRailStyle, measureLabelWidths, LABEL_RAIL_MAX } =
  await import('../src/client/components/LabelRail/index.tsx')
const { cellLabelText } = await import('../src/client/app/cards.ts')

const kit = readFileSync(new URL('../src/client/components/CardKit/kit.module.css', import.meta.url), 'utf8')

/** A document stand-in that records every probe node and hands back widths in order. */
function fakeDocument(widths) {
  const created = []
  const appended = []
  const removed = []
  const make = () => {
    const node = {
      className: '',
      textContent: '',
      style: { cssText: '' },
      children: [],
      isConnected: true,
      setAttribute() {},
      appendChild(child) {
        this.children.push(child)
        return child
      },
      remove() {
        removed.push(this)
      },
      getBoundingClientRect() {
        return { width: widths.length === 0 ? 0 : widths.shift() }
      },
    }
    created.push(node)
    return node
  }
  return {
    created,
    appended,
    removed,
    document: {
      createElement: make,
      body: {
        appendChild(node) {
          appended.push(node)
          return node
        },
      },
    },
  }
}

function withDocument(fake, run) {
  const previous = { document: globalThis.document, fonts: globalThis.document?.fonts }
  globalThis.document = fake.document
  try {
    return run(fake)
  } finally {
    globalThis.document = previous.document
  }
}

test('the rail is the widest measured label, rounded up', () => {
  assert.equal(labelRailWidth([41.2, 96.4, 12]), 97)
  assert.equal(labelRailWidth([41.2, 41.8]), 42, 'the widest label is never cut by rounding down')
})

test('the rail never exceeds the label cap', () => {
  assert.equal(LABEL_RAIL_MAX, 120)
  assert.equal(labelRailWidth([80, 240]), LABEL_RAIL_MAX)
})

test('nothing measured means no rail', () => {
  assert.equal(labelRailWidth([]), 0)
  assert.equal(labelRailWidth(undefined), 0)
  assert.equal(labelRailWidth([0, -3, Number.NaN, Number.POSITIVE_INFINITY]), 0)
  assert.deepEqual(labelRailStyle(0), {})
  assert.deepEqual(labelRailStyle(undefined), {})
  assert.deepEqual(labelRailStyle(72), { '--dsh-ip-label-width': '72px' })
})

test('the label text falls back from the custom name to the metadata name and id', () => {
  assert.equal(cellLabelText({ metric: 'm1', label: ' 可用余额 ' }, { label: '余额' }), '可用余额')
  assert.equal(cellLabelText({ metric: 'm1', label: '   ' }, { label: '余额' }), '余额')
  assert.equal(cellLabelText({ metric: 'm1' }, { label: undefined }), 'm1')
  assert.equal(cellLabelText({ metric: 'm1' }, undefined), 'm1')
})

test('every label is measured with the card label typography and lifted geometry', () => {
  const fake = fakeDocument([42.5, 118.2, 12])
  withDocument(fake, () => {
    const widths = measureLabelWidths(['Humidity', 'Feels like temperature', 'Wind'])
    assert.deepEqual(widths, [42.5, 118.2, 12])
  })
  const labels = fake.created.filter(node => node.children.length === 0 && node.className !== '')
  assert.equal(labels.length, 3)
  for (const node of labels) {
    assert.equal(node.className, 'label', 'probes reuse the shared label class')
    assert.match(node.style.cssText, /width:max-content/)
    assert.match(node.style.cssText, /max-width:none/, 'the label cap is lifted for measurement')
    assert.match(node.style.cssText, /overflow:visible/)
  }
  assert.equal(fake.removed.length, 3, 'probe nodes never stay behind')
})

test('the probe host is created once and stays off the visible surface', () => {
  const first = fakeDocument([10])
  withDocument(first, () => measureLabelWidths(['a']))
  const host = first.appended[0]
  assert.ok(host, 'a probe host is appended to the body')
  assert.match(host.style.cssText, /position:absolute/)
  assert.match(host.style.cssText, /visibility:hidden/)
  assert.match(host.style.cssText, /pointer-events:none/)
})

test('a missing document measures nothing instead of throwing', () => {
  const previous = globalThis.document
  delete globalThis.document
  try {
    assert.deepEqual(measureLabelWidths(['a']), [])
  } finally {
    globalThis.document = previous
  }
})

test('the card carries the rail as one scoped custom property', () => {
  const rail = kit.match(/\.card\[data-label-rail="true"\] \.label\{([^}]*)\}/)?.[1] ?? ''
  assert.ok(rail, 'the rail rule exists on the card')
  assert.match(rail, /width:var\(--dsh-ip-label-width\)/)
  assert.match(rail, /max-width:var\(--dsh-ip-label-width\)/)
  const stacked = kit.match(/\.cell\[data-cell-layout="stacked"\] \.label\{([^}]*)\}/)?.[1] ?? ''
  assert.match(stacked, /max-width:100%/, 'a stacked label still clips inside the cell')
})
