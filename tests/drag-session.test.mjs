/**
 * Drag-session contract: a pointer inside the source strip previews a sort,
 * leaving the strip switches to pinning, and only a release inside the strip
 * commits - once - while Escape never commits. Uses a tiny fake DOM because the
 * session deliberately lives in the shared store, not in a component.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../src/client/app/store.ts'
import { sortSlotCards } from '../src/client/app/constants.ts'

const rect = (top, height, left = 0, width = 200) => ({
  top, height, left, width, right: left + width, bottom: top + height,
})

function fakeElement(id, box) {
  return {
    id,
    attributes: { 'data-info-card': id },
    getAttribute(name) { return this.attributes[name] ?? null },
    getBoundingClientRect() { return box },
    setAttribute(name, value) { this.attributes[name] = value },
    removeAttribute(name) { delete this.attributes[name] },
    closest() { return this },
  }
}

function makeDom(cards, containerBox) {
  const listeners = new Map()
  const container = {
    getBoundingClientRect: () => containerBox,
    querySelectorAll: () => cards,
  }
  const element = fakeElement('c3', cards[2].getBoundingClientRect())
  const clone = { style: {}, setAttribute() {}, removeAttribute() {}, remove() {} }
  element.cloneNode = () => clone
  element.closest = () => element
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { appendChild() {} },
  }
  const window = {
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener(type, handler) { listeners.set(type, handler) },
    removeEventListener(type) { listeners.delete(type) },
  }
  return { document, window, container, element, listeners }
}

const layout = {
  version: 1, revision: 1, zones: {},
  cards: [
    { id: 'c1', zone: 'top-right', metrics: ['m'], anchor: { kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide' } },
    { id: 'c2', zone: 'top-right', metrics: ['m'], anchor: { kind: 'slot', slot: 'shell.bottom', order: 1, fallback: 'hide' } },
    { id: 'c3', zone: 'top-right', metrics: ['m'], anchor: { kind: 'slot', slot: 'shell.bottom', order: 2, fallback: 'hide' } },
  ],
}

function harness(t) {
  const cards = [
    fakeElement('c1', rect(0, 40, 300)),
    fakeElement('c2', rect(48, 60, 300)),
    fakeElement('c3', rect(116, 30, 300)),
  ]
  const dom = makeDom(cards, rect(0, 150, 300))
  const saves = []
  globalThis.window = dom.window
  globalThis.document = dom.document
  globalThis.fetch = async (url) => {
    if (url.endsWith('/layout/save')) saves.push(1)
    return {
      status: 200,
      ok: true,
      json: async () => ({ ok: true, value: { layout: structuredClone(layout), revision: 1 } }),
    }
  }
  const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
  const card = layout.cards[2]
  const container = dom.container
  const source = { kind: 'slot', slot: 'shell.bottom', axis: 'column', ids: ['c1', 'c2', 'c3'], container }
  const down = (x = 400, y = 130) => store.beginDrag(card, {
    button: 0, clientX: x, clientY: y,
    preventDefault() {}, stopPropagation() {}, currentTarget: dom.element,
  }, source)
  const move = (x, y) => dom.listeners.get('pointermove')?.({ clientX: x, clientY: y })
  const up = (x, y) => dom.listeners.get('pointerup')?.({ clientX: x, clientY: y })
  const key = name => dom.listeners.get('keydown')?.({ key: name })
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  })
  return { store, layout: store.getSnapshot().layout, saves, down, move, up, key, card, dom }
}

const OVERLAY = { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const bottomSlot = (width = 1000) => ({
  left: 0, top: 700, right: width, bottom: 800, width, height: 100,
})

/** Mirrors a browser DOMRect: every layout field lives on the prototype, not as an own key. */
class DOMRectLike {
  constructor(left, top, width, height) {
    Object.defineProperty(this, '_rect', { value: { left, top, width, height } })
  }
  get left() { return this._rect.left }
  get top() { return this._rect.top }
  get width() { return this._rect.width }
  get height() { return this._rect.height }
  get right() { return this._rect.left + this._rect.width }
  get bottom() { return this._rect.top + this._rect.height }
  get x() { return this._rect.left }
  get y() { return this._rect.top }
}

function makeDockDom(options = {}) {
  const overlayRect = options.overlayRect ?? OVERLAY
  const bottomRect = options.bottomRect
  const listeners = new Map()
  const overlay = { getBoundingClientRect: () => overlayRect }
  const bottom = bottomRect === undefined ? null : { getBoundingClientRect: () => bottomRect }
  const document = {
    querySelector(selector) {
      if (selector === '[data-shell-overlay]') return overlay
      if (selector === '[data-shell-bottom]') return bottom
      return null
    },
    querySelectorAll: () => [],
    body: { appendChild() {} },
  }
  const window = {
    innerWidth: overlayRect.width ?? overlayRect.right - overlayRect.left,
    innerHeight: overlayRect.height ?? overlayRect.bottom - overlayRect.top,
    addEventListener(type, handler) { listeners.set(type, handler) },
    removeEventListener(type) { listeners.delete(type) },
  }
  return { document, window, listeners }
}

function dockHarness(t, options) {
  const dom = makeDockDom(options)
  const layout = structuredClone(options.layout)
  const saves = []
  globalThis.window = dom.window
  globalThis.document = dom.document
  globalThis.fetch = async (url) => {
    if (url.endsWith('/layout/save')) saves.push(1)
    return {
      status: 200,
      ok: true,
      json: async () => ({ ok: true, value: { layout: structuredClone(layout), revision: 1 } }),
    }
  }
  const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
  const card = layout.cards.find(entry => entry.id === options.cardId)
  const element = fakeElement(options.cardId, options.cardRect)
  const clone = { style: {}, setAttribute() {}, removeAttribute() {}, remove() {} }
  element.cloneNode = () => clone
  const down = (x, y) => store.beginDrag(card, {
    button: 0, clientX: x, clientY: y,
    preventDefault() {}, stopPropagation() {}, currentTarget: element,
  }, options.source)
  const move = (x, y) => dom.listeners.get('pointermove')?.({ clientX: x, clientY: y })
  const up = (x, y) => dom.listeners.get('pointerup')?.({ clientX: x, clientY: y })
  const key = name => dom.listeners.get('keydown')?.({ key: name })
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  })
  return { store, saves, down, move, up, key, element, clone }
}

const rows = [{ cells: [{ metric: 'm1' }] }]
const freeCard = (id, x = 300, y = 700, width = 100, height = 100) => ({
  id, zone: 'top-right', rows, width: { unit: 'auto', value: 240 }, height: { unit: 'auto', value: 96 },
  anchor: { kind: 'free', x, y },
})

test('a sort drag previews the order, switches to pinning outside the strip, and commits once', async (t) => {
  const { store, saves, down, move, up, dom } = harness(t)
  await store.loadLayout()

  down()
  move(400, 10)
  assert.equal(store.getSnapshot().drag.mode, 'sort')
  assert.deepEqual(store.getSnapshot().drag.sort.ids, ['c3', 'c1', 'c2'])
  assert.deepEqual(store.getSnapshot().drag.sort.ids.length, 3)
  assert.equal(store.getSnapshot().drag.target, undefined, 'no pin target while sorting')
  assert.equal(dom.element.attributes['data-drag-source'], '', 'the source card is marked')
  assert.equal(saves.length, 0, 'dragging never saves')

  move(400, 210)
  assert.equal(store.getSnapshot().drag.mode, 'pin', 'leaving the buffer switches to pinning')
  assert.equal(store.getSnapshot().drag.sort, null)

  move(400, 10)
  assert.equal(store.getSnapshot().drag.mode, 'sort', 'returning resumes the preview')

  up(400, 10)
  assert.equal(store.getSnapshot().drag, null)
  assert.equal(store.getSnapshot().announcement, 'Moved to position 1')
  assert.deepEqual(sortSlotCards(store.getSnapshot().layout.cards).map(card => card.id), ['c3', 'c1', 'c2'])
  await new Promise(resolve => setTimeout(resolve, 380))
  assert.equal(saves.length, 1, 'one save after the release')
})

test('a card border entering the narrow bottom edge zone snaps while the pointer stays away', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 700, 100, 50)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(700, 50, 300, 100),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()
  const before = JSON.stringify(h.store.getSnapshot().layout)

  h.down(350, 720)
  h.move(350, 770)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.vertical, 'bottom')
  assert.equal(drag.snap.horizontal, null)
  assert.equal(drag.target, undefined)
  assert.equal(JSON.stringify(h.store.getSnapshot().layout), before, 'no layout writes while previewing')
  assert.equal(h.saves.length, 0, 'dragging never saves')
  assert.equal(drag.snap.top, 734, 'the dock target is still resolved while dragging')
  assert.equal(h.clone.style.left, '300px', 'the free axis keeps the pointer-derived x position')
  assert.equal(h.clone.style.top, '734px', 'the ghost snaps to the bottom dock line')

  h.up(350, 770)
  const anchor = h.store.getSnapshot().layout.cards[0].anchor
  assert.deepEqual(anchor, { kind: 'edge', edge: 'bottom', x: 300 })
  await wait(380)
  assert.equal(h.saves.length, 1, 'one save after the release')
})

test('a slot target wins when the card border reaches the bottom dock line', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 690, 100, 100)],
  }
  const bottomRect = { left: 0, top: 700, right: 1000, bottom: 800, width: 1000, height: 100 }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(690, 100, 300, 100),
    bottomRect,
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 740)
  h.move(360, 750)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null, 'the slot target takes priority over the edge dock')
  assert.ok(drag.rects['shell.bottom'], 'the slot target was available')
  assert.equal(drag.target, 'shell.bottom', 'the slot target remains highlighted')
  h.up(360, 750)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, {
    kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide',
  })
})

test('a slot target also beats a horizontal edge that would otherwise take over sorting', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 800, 650, 100, 50)],
  }
  const bottomRect = { left: 0, top: 700, right: 1000, bottom: 800, width: 1000, height: 100 }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(650, 50, 800, 100),
    bottomRect,
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(850, 670)
  h.move(990, 730)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null, 'the slot target wins over the right-edge dock')
  assert.equal(drag.target, 'shell.bottom')
  h.up(990, 730)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, {
    kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide',
  })
})

test('edge anchors store coordinates relative to the frame', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 700, 100, 50)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(780, 50, 350, 100),
    overlayRect: { left: 50, top: 80, right: 1050, bottom: 880, width: 1000, height: 800 },
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(400, 800)
  h.move(400, 850)
  assert.equal(h.store.getSnapshot().drag.mode, 'pin')
  assert.equal(h.store.getSnapshot().drag.snap.vertical, 'bottom')
  h.up(400, 850)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'bottom', x: 300 })
  await wait(380)
})

test('without an edge snap, the same drag still pins to the hit slot', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 650, 100, 100)],
  }
  const bottomRect = { left: 0, top: 700, right: 1000, bottom: 800, width: 1000, height: 100 }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(650, 100, 300, 100),
    bottomRect,
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 750)
  h.move(360, 750)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null)
  assert.equal(drag.target, 'shell.bottom')
})

test('a card dragged to an open area still becomes free', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 200, 100, 50)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(200, 50, 300, 100),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 225)
  h.move(600, 400)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null)
  assert.equal(drag.target, undefined)

  h.up(600, 400)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'free', x: 550, y: 375 })
  await wait(380)
})

test('a single-edge card follows the pointer along its edge and keeps its other cards still', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-right', rows, anchor: { kind: 'edge', edge: 'right', y: 200 } },
      { id: 'c2', zone: 'top-right', rows, anchor: { kind: 'edge', edge: 'right', y: 400 } },
    ],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(200, 50, 884, 100),
    source: { kind: 'edge', edge: 'right' },
  })
  await h.store.loadLayout()

  h.down(900, 210)
  h.move(900, 260)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null)

  h.up(900, 260)
  const cards = h.store.getSnapshot().layout.cards
  assert.deepEqual(cards.find(card => card.id === 'c1').anchor, { kind: 'edge', edge: 'right', y: 250 })
  assert.deepEqual(cards.find(card => card.id === 'c2').anchor, { kind: 'edge', edge: 'right', y: 400 })
  await wait(380)
})

test('dragging an edge-docked card inward past the release threshold frees it', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows, anchor: { kind: 'edge', edge: 'right', y: 200 } }],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(200, 50, 884, 100),
    source: { kind: 'edge', edge: 'right' },
  })
  await h.store.loadLayout()

  h.down(900, 210)
  h.move(840, 210)
  assert.equal(h.store.getSnapshot().drag.mode, 'pin')
  h.up(840, 210)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'free', x: 824, y: 200 })
  await wait(380)
})

test('a two-edge drop joins the corner stack at its bottom end', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'br1', zone: 'bottom-right', rows, anchor: { kind: 'floating', zone: 'bottom-right' } },
      freeCard('c2', 300, 200, 100, 50),
      { id: 'other', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
      { id: 'br2', zone: 'bottom-right', rows, anchor: { kind: 'floating', zone: 'bottom-right' } },
    ],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c2',
    cardRect: rect(200, 50, 300, 100),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 225)
  h.move(946, 771)
  assert.equal(h.store.getSnapshot().drag.mode, 'pin')
  assert.equal(h.store.getSnapshot().drag.snap.horizontal, 'right')
  assert.equal(h.store.getSnapshot().drag.snap.vertical, 'bottom')

  h.up(946, 771)
  const cards = h.store.getSnapshot().layout.cards
  assert.deepEqual(cards.map(card => card.id), ['br1', 'other', 'br2', 'c2'])
  assert.deepEqual(cards.find(card => card.id === 'c2').anchor, { kind: 'floating', zone: 'bottom-right' })
  assert.equal(cards.find(card => card.id === 'c2').zone, 'bottom-right')
  await wait(380)
})

test('a two-edge drop joins the top corner stack at its top end', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'tr1', zone: 'top-right', rows, anchor: { kind: 'floating', zone: 'top-right' } },
      freeCard('c2', 300, 200, 100, 50),
      { id: 'other', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
      { id: 'tr2', zone: 'top-right', rows, anchor: { kind: 'floating', zone: 'top-right' } },
    ],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c2',
    cardRect: rect(200, 50, 300, 100),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 225)
  h.move(946, 29)
  assert.equal(h.store.getSnapshot().drag.mode, 'pin')
  assert.equal(h.store.getSnapshot().drag.snap.horizontal, 'right')
  assert.equal(h.store.getSnapshot().drag.snap.vertical, 'top')

  h.up(946, 29)
  const cards = h.store.getSnapshot().layout.cards
  assert.deepEqual(cards.map(card => card.id), ['c2', 'tr1', 'other', 'tr2'])
  await wait(380)
})

test('a source slot near a window edge keeps live sorting ahead of docking', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows, anchor: { kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide' } }],
  }
  const container = {
    getBoundingClientRect: () => rect(740, 50, 300, 300),
    querySelectorAll: () => [],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(740, 50, 300, 100),
    source: { kind: 'slot', slot: 'shell.bottom', axis: 'column', ids: ['c1'], container },
  })
  await h.store.loadLayout()

  h.down(350, 750)
  h.move(350, 760)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'sort')
  assert.equal(drag.snap, null)
})

test('a column slot card can dock on a perpendicular edge while the pointer is still in its strip', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-right', rows, anchor: { kind: 'slot', slot: 'sidebar.footer.action', order: 0, fallback: 'hide' } },
    ],
  }
  const container = {
    getBoundingClientRect: () => rect(550, 150, 0, 300),
    querySelectorAll: () => [],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(600, 50, 20, 100),
    source: { kind: 'slot', slot: 'sidebar.footer.action', axis: 'column', ids: ['c1'], container },
  })
  await h.store.loadLayout()

  h.down(70, 625)
  h.move(58, 625)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'left')
  assert.equal(h.clone.style.left, '16px')
  h.key('Escape')
})

test('a corner card can leave its stack horizontally and dock at the right edge', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
      { id: 'c2', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
    ],
  }
  const stackCards = [
    fakeElement('c1', rect(20, 50, 16, 100)),
    fakeElement('c2', rect(78, 50, 16, 100)),
  ]
  const container = {
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1024, bottom: 200, width: 1024, height: 200 }),
    querySelectorAll: () => stackCards,
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c2',
    cardRect: rect(78, 50, 16, 100),
    overlayRect: { left: 0, top: 0, right: 1024, bottom: 768, width: 1024, height: 768 },
    source: { kind: 'floating', zone: 'top-left', axis: 'column', ids: ['c1', 'c2'], container },
  })
  await h.store.loadLayout()

  h.down(50, 90)
  h.move(960, 150)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin', 'the pointer is inside the stack box but outside its card cluster')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null)
  assert.equal(h.clone.style.left, '908px', 'the card snaps to the right dock line')
  assert.equal(h.clone.style.top, '138px', 'the free axis keeps the pointer position')
})

test('docking a corner card to the right keeps its current y', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
    ],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(16, 50, 16, 100),
    overlayRect: { left: 0, top: 0, right: 1024, bottom: 768, width: 1024, height: 768 },
    source: { kind: 'floating', zone: 'top-left' },
  })
  await h.store.loadLayout()

  h.down(50, 40)
  h.move(954, 424)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null, 'the old corner top edge is not carried into the drag')
  assert.equal(h.clone.style.top, '400px')

  h.up(954, 424)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'right', y: 400 })
  await wait(380)
})

test('a floating corner card can dock to the left and top while the pointer is still in its stack', async (t) => {
  for (const scenario of [
    { x: 58, y: 41, axis: 'horizontal', side: 'left' },
    { x: 66, y: 33, axis: 'vertical', side: 'top' },
  ]) {
    const layout = {
      version: 2, revision: 1, zones: {},
      cards: [
        { id: 'c1', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
      ],
    }
    const stackCards = [fakeElement('c1', rect(16, 50, 16, 100))]
    const container = {
      getBoundingClientRect: () => rect(16, 50, 16, 100),
      querySelectorAll: () => stackCards,
    }
    const h = dockHarness(t, {
      layout,
      cardId: 'c1',
      cardRect: rect(16, 50, 16, 100),
      overlayRect: { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 },
      source: { kind: 'floating', zone: 'top-left', axis: 'column', ids: ['c1'], container },
    })
    await h.store.loadLayout()

    h.down(66, 41)
    h.move(scenario.x, scenario.y)
    const drag = h.store.getSnapshot().drag
    assert.equal(drag.mode, 'pin', 'the edge zone wins while the pointer is still over the stack')
    assert.equal(drag.snap[scenario.axis], scenario.side)
    h.key('Escape')
  }
})

test('switching from the top edge to the right edge drops the old top edge', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-left', rows, anchor: { kind: 'edge', edge: 'top', x: 300 } },
    ],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(16, 50, 300, 100),
    source: { kind: 'edge', edge: 'top' },
  })
  await h.store.loadLayout()

  h.down(350, 41)
  h.move(954, 41)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null, 'the old top edge is released rather than forming a stale corner')
  assert.equal(h.clone.style.top, '16px')

  h.up(954, 41)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'right', y: 16 })
  await wait(380)
})

test('sorting inside a corner stack still works within the card cluster', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [
      { id: 'c1', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
      { id: 'c2', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } },
    ],
  }
  const stackCards = [
    fakeElement('c1', rect(20, 50, 16, 100)),
    fakeElement('c2', rect(78, 50, 16, 100)),
  ]
  const container = {
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1024, bottom: 200, width: 1024, height: 200 }),
    querySelectorAll: () => stackCards,
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c2',
    cardRect: rect(78, 50, 16, 100),
    overlayRect: { left: 0, top: 0, right: 1024, bottom: 768, width: 1024, height: 768 },
    source: { kind: 'floating', zone: 'top-left', axis: 'column', ids: ['c1', 'c2'], container },
  })
  await h.store.loadLayout()

  h.down(50, 90)
  h.move(50, 40)
  assert.equal(h.store.getSnapshot().drag.mode, 'sort')
  assert.deepEqual(h.store.getSnapshot().drag.sort.ids, ['c2', 'c1'])
  h.key('Escape')
})

test('Escape cancels a docking preview without touching the layout', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 700, 100, 50)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(700, 50, 300, 100),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()
  const before = JSON.stringify(h.store.getSnapshot().layout)

  h.down(350, 720)
  h.move(350, 770)
  assert.equal(h.store.getSnapshot().drag.mode, 'pin')
  assert.equal(h.store.getSnapshot().drag.snap.vertical, 'bottom')
  h.key('Escape')

  assert.equal(h.store.getSnapshot().drag, null)
  assert.equal(JSON.stringify(h.store.getSnapshot().layout), before)
  await wait(380)
  assert.equal(h.saves.length, 0)
})

test('Escape cancels the preview without touching the layout', async (t) => {
  const { store, saves, down, move, key } = harness(t)
  await store.loadLayout()
  const before = JSON.stringify(store.getSnapshot().layout)

  down()
  move(400, 10)
  assert.equal(store.getSnapshot().drag.mode, 'sort')
  key('Escape')

  assert.equal(store.getSnapshot().drag, null)
  assert.equal(JSON.stringify(store.getSnapshot().layout), before, 'layout unchanged')
  await new Promise(resolve => setTimeout(resolve, 380))
  assert.equal(saves.length, 0, 'cancelling never saves')
})

test('a row axis previews along the horizontal midpoint', async (t) => {
  const cards = [
    fakeElement('c1', rect(0, 28, 0, 80)),
    fakeElement('c2', rect(0, 28, 88, 120)),
    fakeElement('c3', rect(0, 28, 216, 90)),
  ]
  const dom = makeDom(cards, { top: 0, height: 28, left: 0, width: 306, right: 306, bottom: 28 })
  globalThis.window = dom.window
  globalThis.document = dom.document
  globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ ok: true, value: { layout: structuredClone(layout), revision: 1 } }) })
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  })
  const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
  store.beginDrag(layout.cards[2], {
    button: 0, clientX: 220, clientY: 10,
    preventDefault() {}, stopPropagation() {}, currentTarget: dom.element,
  }, { kind: 'slot', slot: 'shell.bottom', axis: 'row', ids: ['c1', 'c2', 'c3'], container: dom.container })
  dom.listeners.get('pointermove')?.({ clientX: 10, clientY: 10 })
  assert.deepEqual(store.getSnapshot().drag.sort.ids, ['c3', 'c1', 'c2'], 'left of the first midpoint inserts first')
  dom.listeners.get('pointermove')?.({ clientX: 330, clientY: 10 })
  assert.deepEqual(store.getSnapshot().drag.sort.ids, ['c1', 'c2', 'c3'], 'right of every midpoint inserts last')
})

test('DOMRect-shaped elements keep free drops and single-edge anchors finite', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 200, 100, 50)],
  }
  const frame = () => new DOMRectLike(50, 80, 1000, 800)

  const free = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: new DOMRectLike(350, 280, 100, 50),
    overlayRect: frame(),
    source: { kind: 'free' },
  })
  await free.store.loadLayout()
  free.down(400, 305)
  free.move(650, 480)
  assert.equal(free.store.getSnapshot().drag.mode, 'pin')
  assert.equal(free.store.getSnapshot().drag.snap, null)
  free.up(650, 480)
  assert.deepEqual(free.store.getSnapshot().layout.cards[0].anchor, { kind: 'free', x: 550, y: 375 })

  const right = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: new DOMRectLike(350, 280, 100, 50),
    overlayRect: frame(),
    source: { kind: 'free' },
  })
  await right.store.loadLayout()
  right.down(400, 305)
  right.move(992, 620)
  assert.equal(right.store.getSnapshot().drag.snap.horizontal, 'right')
  assert.equal(right.store.getSnapshot().drag.snap.vertical, null)
  right.up(992, 620)
  const rightAnchor = right.store.getSnapshot().layout.cards[0].anchor
  assert.deepEqual(rightAnchor, { kind: 'edge', edge: 'right', y: 515 })

  const left = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: new DOMRectLike(300, 400, 100, 50),
    overlayRect: new DOMRectLike(0, 0, 1000, 800),
    source: { kind: 'free' },
  })
  await left.store.loadLayout()
  left.down(350, 425)
  left.move(58, 425)
  assert.equal(left.store.getSnapshot().drag.snap.horizontal, 'left')
  left.up(58, 425)
  assert.deepEqual(left.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'left', y: 400 })

  const top = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: new DOMRectLike(300, 100, 100, 50),
    overlayRect: new DOMRectLike(0, 0, 1000, 800),
    source: { kind: 'free' },
  })
  await top.store.loadLayout()
  top.down(350, 125)
  top.move(350, 33)
  assert.equal(top.store.getSnapshot().drag.snap.vertical, 'top')
  top.up(350, 33)
  assert.deepEqual(top.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'top', x: 300 })
})

test('a card on a container 8px inset sorts vertically and docks left only after a further push', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{
      id: 'c1', zone: 'top-right', rows,
      anchor: { kind: 'slot', slot: 'sidebar.footer.action', order: 0, fallback: 'hide' },
    }],
  }
  const container = {
    getBoundingClientRect: () => rect(0, 800, 0, 260),
    querySelectorAll: () => [],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(600, 50, 8, 100),
    source: { kind: 'slot', slot: 'sidebar.footer.action', axis: 'column', ids: ['c1'], container },
  })
  await h.store.loadLayout()

  h.down(58, 625)
  h.move(58, 575)
  let drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'sort', 'a vertical drag keeps sorting while the left border rests on the 8px inset')
  assert.equal(drag.snap, null)

  h.move(57, 575)
  assert.equal(h.store.getSnapshot().drag.mode, 'sort', 'a 1px drift toward the edge does not arm the dock')

  h.move(52, 575)
  drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'left')
  assert.equal(drag.snap.vertical, null)
  h.up(52, 575)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'left', y: 550 })
})

test('a visible right-edge snap keeps priority when the pointer enters a full-width slot', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 300, 100, 100)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(990, 500)
  assert.equal(h.store.getSnapshot().drag.snap.horizontal, 'right')

  h.move(990, 700)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null, 'the bottom edge is not in range yet')
  assert.equal(drag.target, undefined, 'the slot is no longer the active drop target')
  assert.ok(drag.rects['shell.bottom'], 'slot targets remain available while the dock wins')
  h.up(990, 700)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'right', y: 650 })
})

test('a visible right snap still joins a new bottom edge ahead of a slot', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 300, 100, 100)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(990, 400)
  assert.equal(h.store.getSnapshot().drag.snap.horizontal, 'right')

  h.move(990, 790)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, 'bottom')
  assert.equal(drag.target, undefined)
  h.up(990, 790)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, {
    kind: 'floating', zone: 'bottom-right',
  })
})

test('a first simultaneous dock and slot hit keeps slot priority', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 300, 100, 100)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(200),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(150, 784)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null, 'the first snap candidate must not take the slot')
  assert.equal(drag.target, 'shell.bottom')
  h.up(150, 784)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, {
    kind: 'slot', slot: 'shell.bottom', order: 0, fallback: 'hide',
  })
})

test('entering a slot after a snap was displayed keeps dock priority', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 300, 100, 100)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(200),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(350, 784)
  assert.equal(h.store.getSnapshot().drag.snap.vertical, 'bottom')

  h.move(150, 784)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.vertical, 'bottom')
  h.up(150, 784)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'bottom', x: 100 })
})

test('the slot takes priority again after a visible snap is fully released', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [freeCard('c1', 300, 300, 100, 100)],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(),
    source: { kind: 'free' },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(990, 500)
  assert.equal(h.store.getSnapshot().drag.snap.horizontal, 'right')

  h.move(800, 500)
  assert.equal(h.store.getSnapshot().drag.snap, null, 'pulling inward past the release distance drops the snap')

  h.move(610, 790)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null, 'a released snap no longer gives dock priority')
  assert.equal(drag.target, 'shell.bottom')
})

test('a single-edge docked source starts the drag with a visible snap', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows, anchor: { kind: 'edge', edge: 'right', y: 200 } }],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(200, 50, 884, 100),
    bottomRect: bottomSlot(),
    source: { kind: 'edge', edge: 'right' },
  })
  await h.store.loadLayout()

  h.down(900, 210)
  h.move(950, 730)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap.horizontal, 'right')
  assert.equal(drag.snap.vertical, null)
  assert.equal(drag.target, undefined)
  h.up(950, 730)
  assert.deepEqual(h.store.getSnapshot().layout.cards[0].anchor, { kind: 'edge', edge: 'right', y: 720 })
})

test('a corner stack source does not start with dock priority', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{ id: 'c1', zone: 'top-left', rows, anchor: { kind: 'floating', zone: 'top-left' } }],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(16, 100, 16, 100),
    bottomRect: bottomSlot(),
    source: { kind: 'floating', zone: 'top-left' },
  })
  await h.store.loadLayout()

  h.down(50, 50)
  h.move(990, 790)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null, 'the corner old edges are not inherited by the drag')
  assert.equal(drag.target, 'shell.bottom')
  h.key('Escape')
})

test('a slot source does not start with dock priority', async (t) => {
  const layout = {
    version: 2, revision: 1, zones: {},
    cards: [{
      id: 'c1', zone: 'top-right', rows,
      anchor: { kind: 'slot', slot: 'sidebar.footer.action', order: 0, fallback: 'hide' },
    }],
  }
  const container = {
    getBoundingClientRect: () => rect(300, 300, 0, 800),
    querySelectorAll: () => [],
  }
  const h = dockHarness(t, {
    layout,
    cardId: 'c1',
    cardRect: rect(300, 100, 300, 100),
    bottomRect: bottomSlot(),
    source: {
      kind: 'slot', slot: 'sidebar.footer.action', axis: 'column', ids: ['c1'], container,
    },
  })
  await h.store.loadLayout()

  h.down(350, 350)
  h.move(610, 790)
  const drag = h.store.getSnapshot().drag
  assert.equal(drag.mode, 'pin')
  assert.equal(drag.snap, null)
  assert.equal(drag.target, 'shell.bottom')
  h.key('Escape')
})
