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
    fakeElement('c1', rect(0, 40)),
    fakeElement('c2', rect(48, 60)),
    fakeElement('c3', rect(116, 30)),
  ]
  const dom = makeDom(cards, rect(0, 150))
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
  const down = (x = 100, y = 130) => store.beginDrag(card, {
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

test('a sort drag previews the order, switches to pinning outside the strip, and commits once', async (t) => {
  const { store, saves, down, move, up, dom } = harness(t)
  await store.loadLayout()

  down()
  move(100, 10)
  assert.equal(store.getSnapshot().drag.mode, 'sort')
  assert.deepEqual(store.getSnapshot().drag.sort.ids, ['c3', 'c1', 'c2'])
  assert.deepEqual(store.getSnapshot().drag.sort.ids.length, 3)
  assert.equal(store.getSnapshot().drag.target, undefined, 'no pin target while sorting')
  assert.equal(dom.element.attributes['data-drag-source'], '', 'the source card is marked')
  assert.equal(saves.length, 0, 'dragging never saves')

  move(100, 210)
  assert.equal(store.getSnapshot().drag.mode, 'pin', 'leaving the buffer switches to pinning')
  assert.equal(store.getSnapshot().drag.sort, null)

  move(100, 10)
  assert.equal(store.getSnapshot().drag.mode, 'sort', 'returning resumes the preview')

  up(100, 10)
  assert.equal(store.getSnapshot().drag, null)
  assert.equal(store.getSnapshot().announcement, 'Moved to position 1')
  assert.deepEqual(sortSlotCards(store.getSnapshot().layout.cards).map(card => card.id), ['c3', 'c1', 'c2'])
  await new Promise(resolve => setTimeout(resolve, 380))
  assert.equal(saves.length, 1, 'one save after the release')
})

test('Escape cancels the preview without touching the layout', async (t) => {
  const { store, saves, down, move, key } = harness(t)
  await store.loadLayout()
  const before = JSON.stringify(store.getSnapshot().layout)

  down()
  move(100, 10)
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