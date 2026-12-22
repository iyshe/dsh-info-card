/** Shared snapshot/layout store (polling, layout revisions, drag state). */
import {
  SLOT_KEYS, SORT_BUFFER, cardAnchor, effectiveAnchor, insertionIndex,
  reorderZoneCards, sanitizeLayout, sortSlotCards,
} from './constants.ts'
import {
  EDGE_ARM, clampFreeCoordinate, dockStateOf, edgeDistance, resolveDock, sidesInDockRange,
} from './docking.ts'
import { makeT } from './i18n.ts'
import { nextRefreshDelay } from './format.ts'

/**
 * Snapshot a DOMRect as a plain rectangle. DOMRect exposes left/top/width/height
 * only as prototype getters, so `{ ...domRect }` drops every field except the
 * few properties explicitly copied afterwards.
 */
function rectOf(rect) {
  if (rect === null || rect === undefined) return undefined
  const left = rect.left
  const top = rect.top
  const width = rect.width ?? rect.right - rect.left
  const height = rect.height ?? rect.bottom - rect.top
  if (![left, top, width, height].every(value => Number.isFinite(value))) return undefined
  return {
    left, top, width, height,
    right: rect.right ?? left + width,
    bottom: rect.bottom ?? top + height,
  }
}

/** Rect snapshot of the source strip, keyed by card id, used for stable insertion tests. */
function sortRects(container, ids) {
  if (container === null || container === undefined) return []
  const rects = new Map()
  for (const element of container.querySelectorAll('[data-info-card]')) {
    const id = element.getAttribute('data-info-card')
    if (id !== null) rects.set(id, element.getBoundingClientRect())
  }
  return (ids ?? []).map(id => ({ id, rect: rects.get(id) })).filter(entry => entry.rect !== undefined)
}

/** Visual footprint of the cards in a stack, excluding its full-width positioning box. */
function cardArea(container) {
  if (container === null || container === undefined) return undefined
  const elements = container.querySelectorAll?.('[data-info-card]') ?? []
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const element of elements) {
    const rect = element.getBoundingClientRect()
    left = Math.min(left, rect.left)
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  if (!Number.isFinite(left) || right <= left || bottom <= top) return undefined
  return { left, top, right, bottom, width: right - left, height: bottom - top }
}

function expandedRect(rect, buffer) {
  return {
    left: rect.left - buffer, top: rect.top - buffer,
    right: rect.right + buffer, bottom: rect.bottom + buffer,
  }
}

function topClearanceOf(overlay) {
  if (overlay === null || overlay === undefined || typeof getComputedStyle !== 'function') return 0
  const raw = getComputedStyle(overlay).getPropertyValue('--dsh-frame-top-clearance')
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) ? value : 0
}

/** Preview order for a sort drag: the dragged card removed and re-inserted at the target slot. */
function previewOrder(cardId, ids, entries, point, axis) {
  const target = insertionIndex(entries, point, axis, cardId)
  const order = (ids ?? []).filter(id => id !== cardId)
  order.splice(target, 0, cardId)
  return { ids: order, target }
}

export function createStore(ctx: any): any {
  let state: Record<string, any> = {
    snapshot: null, layout: null, definitions: null, revision: 0,
    banner: null, announcement: '', dragging: null, ready: false, slotLive: {}, drag: null,
    cardEditor: null,
    tab: 'platforms',
  }
  const listeners = new Set<() => void>()
  let saveTimer: any = null
  let pendingMutation: any = null
  let retries = 0
  let suppressClickUntil = 0
  let definitionsRevision: any = undefined
  let definitionsInFlight: Promise<any> | null = null
  const notify = () => { for (const listener of [...listeners]) listener() }
  const set = (patch: Record<string, any>) => { state = { ...state, ...patch }; notify() }

  const call = async (endpoint: string, payload?: any) => {
    const response = await fetch(`/info-card/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
      credentials: 'same-origin',
    })
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error('forbidden'), { code: 'forbidden' })
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const result = await response.json()
    if (result === null || result === undefined) throw new Error('channel unavailable')
    if (result.ok !== true) {
      const error: any = new Error(result.error?.message ?? 'request failed')
      error.code = result.error?.code
      error.field = result.error?.details?.field
      throw error
    }
    return result.value
  }

  const locale = () => ctx.locale.getSnapshot().active

  const loadLayout = async () => {
    const value = await call('layout')
    set({ layout: sanitizeLayout(value.layout), revision: value.revision })
  }

  const loadSnapshot = async (endpoint: string, payload?: any) => {
    const value = await call(endpoint, { locale: locale(), ...(payload ?? {}) })
    set({ snapshot: value, banner: null })
    if (value.revision !== undefined && value.revision !== state.revision) {
      await loadLayout()
    }
    if (value.catalogRevision !== undefined && value.catalogRevision !== definitionsRevision) {
      await loadDefinitions()
    }
    return value
  }

  const loadDefinitions = () => {
    if (definitionsInFlight !== null) return definitionsInFlight
    // The locale matters: built-in catalog labels are resolved on the Host.
    definitionsInFlight = (async () => {
      const value = await call('definitions', { locale: locale() })
      definitionsRevision = value.catalogRevision
      set({ definitions: value })
      return value
    })()
    definitionsInFlight = definitionsInFlight.finally(() => { definitionsInFlight = null })
    return definitionsInFlight
  }

  const flush = async () => {
    const layout = sanitizeLayout(state.layout)
    if (layout === null) return
    if (layout !== state.layout) set({ layout })
    try {
      const value = await call('layout/save', { revision: state.revision, layout })
      if (value.conflict === true) {
        const current = sanitizeLayout(value.layout)
        set({ layout: current, revision: value.revision })
        if (pendingMutation !== null && retries < 1) {
          retries += 1
          const replayed = sanitizeLayout(pendingMutation(current))
          set({ layout: replayed })
          saveTimer = setTimeout(flush, 50)
          return
        }
        pendingMutation = null
        retries = 0
        return
      }
      set({ layout: sanitizeLayout(value.layout), revision: value.revision })
      pendingMutation = null
      retries = 0
    } catch (error) {
      set({ banner: error.message })
    }
  }

  const mutateLayout = mutator => {
    if (state.layout === null) return
    const current = sanitizeLayout(state.layout)
    const next = sanitizeLayout(mutator(current))
    set({ layout: next })
    pendingMutation = mutator
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 300)
  }

  const announce = text => set({ announcement: text })

  const setSlotLive = (key, live) => {
    if (state.slotLive[key] === live) return
    set({ slotLive: { ...state.slotLive, [key]: live } })
  }

  /** Open the shared card editor in place; the overlay host renders it without leaving the view. */
  const openCardEditor = (cardId, trigger?) => {
    set({ cardEditor: { cardId, trigger: trigger ?? null } })
    if (state.definitions === null) {
      void loadDefinitions().catch(error => set({ banner: error.message }))
    }
  }

  const closeCardEditor = () => set({ cardEditor: null })

  const rectForProbe = probe => {
    let element = probe.parentElement
    for (let depth = 0; depth < 6 && element !== null; depth += 1, element = element.parentElement) {
      const rect = element.getBoundingClientRect()
      if (rect.width >= 40 && rect.height >= 8) return rect
    }
    const own = probe.getBoundingClientRect()
    const width = Math.max(own.width, 240)
    const left = own.left
    return {
      left, top: Math.max(0, own.top - 12), width, height: 28,
      right: left + width, bottom: Math.max(0, own.top - 12) + 28,
    }
  }

  const slotRects = () => {
    const rects = {}
    const overlay = document.querySelector('[data-shell-overlay]')?.getBoundingClientRect()
    const bottom = document.querySelector('[data-shell-bottom]')
    if (bottom !== null) {
      const rect = bottom.getBoundingClientRect()
      if (rect.width > 8 && rect.height > 8) {
        rects['shell.bottom'] = rect
      } else if (overlay !== undefined && overlay !== null) {
        rects['shell.bottom'] = {
          left: overlay.left + 8,
          top: overlay.top + overlay.height - 48,
          width: overlay.width - 16,
          height: 40,
          right: overlay.left + overlay.width - 8,
          bottom: overlay.top + overlay.height - 8,
        }
      }
    }
    for (const slot of SLOT_KEYS) {
      if (slot === 'shell.bottom') continue
      const probe = document.querySelector(`[data-info-card-probe="${slot}"]`)
      if (probe !== null) {
        const rect = rectForProbe(probe)
        if (rect.width > 0 && rect.height > 0) rects[slot] = rect
      }
    }
    return rects
  }

  const insideRect = (x, y, rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

  const hitSlot = (x: number, y: number, rects: Record<string, any>) => {
    let best: any
    for (const [slot, rect] of Object.entries(rects)) {
      if (!insideRect(x, y, rect)) continue
      if (best === undefined || rect.width * rect.height < best.rect.width * best.rect.height) best = { slot, rect }
    }
    return best?.slot
  }

  const nextOrder = (layout, slot) => {
    const orders = layout.cards.map(cardAnchor)
      .filter(anchor => anchor.kind === 'slot' && anchor.slot === slot)
      .map(anchor => anchor.order ?? 0)
    return orders.length === 0 ? 0 : Math.max(...orders) + 1
  }

  const reorderSlotTo = (cardId, slot, index) => {
    mutateLayout(current => {
      const ids = sortSlotCards(current.cards.filter(card => {
        const anchor = cardAnchor(card)
        return anchor.kind === 'slot' && anchor.slot === slot
      })).map(card => card.id).filter(id => id !== cardId)
      ids.splice(Math.max(0, Math.min(ids.length, index)), 0, cardId)
      const orderById = new Map(ids.map((id, position) => [id, position]))
      return {
        ...current,
        cards: current.cards.map(card => orderById.has(card.id)
          ? {
              ...card,
              anchor: {
                ...cardAnchor(card), kind: 'slot', slot,
                order: orderById.get(card.id), fallback: cardAnchor(card).fallback ?? 'hide',
              },
            }
          : card),
      }
    })
  }

  const reorderZoneTo = (cardId, zone, index) => {
    const live = state.slotLive
    mutateLayout(current => {
      const zoneOf = card => {
        const anchor = effectiveAnchor(card, live)
        return anchor?.kind === 'floating' ? anchor.zone : undefined
      }
      return {
        ...current,
        cards: reorderZoneCards(current.cards, zone, zoneOf, cardId, index),
      }
    })
  }

  const insertCardIntoZone = (cardId, zone, atStart) => {
    const live = state.slotLive
    mutateLayout(current => {
      const dragged = current.cards.find(entry => entry.id === cardId)
      if (dragged === undefined) return current
      const zoneOf = card => {
        const anchor = effectiveAnchor(card, live)
        return anchor?.kind === 'floating' ? anchor.zone : undefined
      }
      const rest = current.cards.filter(entry => entry.id !== cardId)
      const indexes = []
      for (let index = 0; index < rest.length; index += 1) {
        if (zoneOf(rest[index]) === zone) indexes.push(index)
      }
      const insertAt = indexes.length === 0
        ? rest.length
        : atStart
          ? indexes[0]
          : indexes[indexes.length - 1] + 1
      const moved = { ...dragged, zone, anchor: { kind: 'floating', zone } }
      return { ...current, cards: [...rest.slice(0, insertAt), moved, ...rest.slice(insertAt)] }
    })
  }

  const applyDock = (card, snap, overlayRect, topClearance) => {
    if (snap.horizontal !== null && snap.vertical !== null) {
      insertCardIntoZone(card.id, `${snap.vertical}-${snap.horizontal}`, snap.vertical === 'top')
      return
    }
    const anchor = snap.horizontal !== null
      ? {
          kind: 'edge',
          edge: snap.horizontal,
          y: clampFreeCoordinate({
            edge: snap.horizontal,
            frame: overlayRect,
            cardWidth: snap.width,
            cardHeight: snap.height,
            topClearance,
            value: snap.top,
          }) - overlayRect.top,
        }
      : {
          kind: 'edge',
          edge: snap.vertical,
          x: clampFreeCoordinate({
            edge: snap.vertical,
            frame: overlayRect,
            cardWidth: snap.width,
            cardHeight: snap.height,
            topClearance,
            value: snap.left,
          }) - overlayRect.left,
        }
    mutateLayout(current => ({
      ...current,
      cards: current.cards.map(entry => entry.id === card.id ? { ...entry, anchor } : entry),
    }))
  }

  const applyDrop = (card, pointer, targetSlot, source, grab, overlayRect) => {
    const axis = source.axis ?? 'column'
    if (targetSlot !== undefined) {
      if (source.kind === 'slot' && source.slot === targetSlot) {
        const probe = document.querySelector(`[data-info-card-probe="${targetSlot}"]`)
        const container = source.container ?? probe?.parentElement
        const ids = container === undefined || container === null
          ? []
          : [...container.querySelectorAll('[data-info-card]')].map(element => element.getAttribute('data-info-card')).filter(id => id !== null)
        reorderSlotTo(card.id, targetSlot, insertionIndex(sortRects(container, ids), pointer, axis, card.id))
        return
      }
      mutateLayout(current => ({
        ...current,
        cards: current.cards.map(entry => entry.id === card.id
          ? {
              ...entry,
              anchor: {
                kind: 'slot', slot: targetSlot, order: nextOrder(current, targetSlot),
                fallback: cardAnchor(entry).fallback ?? 'hide',
              },
            }
          : entry),
      }))
      return
    }
    if (source.kind === 'floating') {
      const stack = source.container ?? document.querySelector(`[data-stack][data-zone="${source.zone}"]`)
      const rect = cardArea(stack)
      if (rect !== undefined && rect !== null && insideRect(pointer.x, pointer.y, rect)) {
        const ids = [...stack.querySelectorAll('[data-info-card]')].map(element => element.getAttribute('data-info-card')).filter(id => id !== null)
        reorderZoneTo(card.id, source.zone, insertionIndex(sortRects(stack, ids), pointer, axis, card.id))
        return
      }
    }
    const x = Math.max(0, Math.min(overlayRect.width - 24, pointer.x - overlayRect.left - grab.x))
    const y = Math.max(0, Math.min(overlayRect.height - 24, pointer.y - overlayRect.top - grab.y))
    mutateLayout(current => ({
      ...current,
      cards: current.cards.map(entry => entry.id === card.id ? { ...entry, anchor: { kind: 'free', x, y } } : entry),
    }))
  }

  const beginDrag = (card, event, source) => {
    if (event.button !== undefined && event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const cardElement = event.currentTarget?.closest?.('[data-info-card]') ?? undefined
    const cardRect = rectOf(cardElement?.getBoundingClientRect())
    const overlay = document.querySelector('[data-shell-overlay]')
    const overlayRect = rectOf(overlay?.getBoundingClientRect()) ?? {
      left: 0, top: 0, width: window.innerWidth, height: window.innerHeight,
      right: window.innerWidth, bottom: window.innerHeight,
    }
    const topClearance = topClearanceOf(overlay)
    const grab = cardRect ? { x: event.clientX - cardRect.left, y: event.clientY - cardRect.top } : { x: 0, y: 0 }
    // Sides already touched at drag start are armed again once the border leaves
    // the zone or travels EDGE_ARM further toward that edge. The second path is
    // what lets a card sitting on a container's 8px inset dock to that side.
    const blockedSides = new Map<string, number>()
    if (cardRect) {
      const input = { frame: overlayRect, card: cardRect, topClearance }
      for (const side of sidesInDockRange(input)) {
        blockedSides.set(side, edgeDistance(side, input))
      }
    }
    const start = { x: event.clientX, y: event.clientY }
    const label = card.label ?? card.id
    const axis = source?.axis === 'row' || source?.axis === 'column' ? source.axis : 'column'
    const sourceIds = Array.isArray(source?.ids) ? source.ids : []
    const entries = sortRects(source?.container, sourceIds)
    const cardWidth = cardRect?.width ?? (cardRect?.right - cardRect?.left)
    const cardHeight = cardRect?.height ?? (cardRect?.bottom - cardRect?.top)
    let dockState = dockStateOf(effectiveAnchor(card, state.slotLive))
    // Only a snap that the user actually saw may give docking priority over a
    // slot. Candidate dockState survives a slot win, so it is not a safe flag.
    let visibleSnap = source?.kind === 'edge'
    let active = false
    let ghost
    const ensureGhost = () => {
      if (ghost !== undefined || cardElement === undefined || cardRect === undefined) return
      const clone = cardElement.cloneNode(true)
      clone.removeAttribute('data-info-card')
      clone.setAttribute('aria-hidden', 'true')
      clone.setAttribute('data-drag-clone', '')
      Object.assign(clone.style, {
        position: 'fixed', margin: '0', zIndex: '60', pointerEvents: 'none', opacity: '0.96',
        width: `${cardRect.width}px`, height: `${cardRect.height}px`,
        left: `${cardRect.left}px`, top: `${cardRect.top}px`,
      })
      document.body.appendChild(clone)
      ghost = clone
      cardElement.setAttribute('data-drag-source', '')
    }
    const placeGhost = (left, top) => {
      if (ghost === undefined) return
      ghost.style.left = `${left}px`
      ghost.style.top = `${top}px`
    }
    const moveGhost = (x, y) => placeGhost(x - grab.x, y - grab.y)
    const releaseGhost = () => {
      if (ghost !== undefined) { ghost.remove(); ghost = undefined }
      cardElement?.removeAttribute('data-drag-source')
    }
    /** Sort preview while the pointer stays on the source strip; dock, pin or free semantics once it leaves. */
    const resolve = (x, y) => {
      const rects = slotRects()
      const target = hitSlot(x, y, rects)
      const containerRect = source?.kind === 'floating'
        ? cardArea(source?.container)
        : source?.container?.getBoundingClientRect?.()
      const valid = source?.kind !== 'free'
        && containerRect !== undefined && containerRect !== null
        && containerRect.width > 0 && containerRect.height > 0
      const ownSlot = source?.kind === 'slot' && target === source.slot
      const otherSlot = target !== undefined && !ownSlot
      const inside = valid && insideRect(x, y, containerRect)
      const withinBuffer = valid && insideRect(x, y, expandedRect(containerRect, SORT_BUFFER))
      let snap = null
      if (cardRect !== undefined && cardRect !== null) {
        const left = x - grab.x
        const top = y - grab.y
        const proposed = {
          left, top, width: cardWidth, height: cardHeight,
          right: left + cardWidth, bottom: top + cardHeight,
        }
        if (blockedSides.size > 0) {
          const input = { frame: overlayRect, card: proposed, topClearance }
          const inZone = sidesInDockRange(input)
          for (const [side, initial] of [...blockedSides]) {
            if (!inZone.some(zone => zone === side)
              || edgeDistance(side as any, input) <= initial - EDGE_ARM) {
              blockedSides.delete(side)
            }
          }
        }
        const result = resolveDock({
          frame: overlayRect,
          card: proposed,
          topClearance,
          state: dockState,
          blocked: [...blockedSides.keys()],
        })
        dockState = { horizontal: result.horizontal, vertical: result.vertical }
        if (result.snapped) snap = result
      }
      const edgeWins = snap !== null && (
        source?.kind === 'floating'
        || (axis === 'row' ? snap.vertical !== null : snap.horizontal !== null)
      )
      // A slot target wins over a new dock candidate. A visible snap already
      // shown during this drag keeps priority instead, so the card does not
      // lose its dock preview when the pointer crosses a slot target.
      const pinSnap = otherSlot && !visibleSnap ? null : snap
      const pinTarget = pinSnap !== null ? undefined : target
      let next
      if (edgeWins) {
        next = { rects, target: pinTarget, mode: 'pin', snap: pinSnap, sort: null }
      } else if (valid && withinBuffer && (!otherSlot || inside)) {
        next = {
          rects,
          target,
          mode: 'sort',
          snap: null,
          sort: previewOrder(card.id, sourceIds, entries, { x, y }, axis),
        }
      } else {
        next = {
          rects,
          target: pinTarget,
          mode: 'pin',
          snap: pinSnap,
          sort: null,
        }
      }
      visibleSnap = next.snap !== null
      return next
    }
    const onMoveEvent = moveEvent => {
      if (!active && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 5) return
      if (!active) {
        active = true
        ensureGhost()
      }
      const next = resolve(moveEvent.clientX, moveEvent.clientY)
      if (next.snap !== null) placeGhost(next.snap.left, next.snap.top)
      else moveGhost(moveEvent.clientX, moveEvent.clientY)
      set({
        drag: {
          cardId: card.id, label, x: moveEvent.clientX, y: moveEvent.clientY, active: true,
          source, axis, mode: next.mode, rects: next.rects,
          target: next.mode === 'pin' ? next.target : undefined,
          sort: next.sort,
          snap: next.snap,
        },
      })
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMoveEvent)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
    }
    const onUp = upEvent => {
      cleanup()
      if (!active) { set({ drag: null }); return }
      suppressClickUntil = Date.now() + 350
      releaseGhost()
      const point = { x: upEvent.clientX, y: upEvent.clientY }
      const next = resolve(point.x, point.y)
      set({ drag: null })
      if (next.mode === 'sort') {
        const commit = previewOrder(card.id, sourceIds, entries, point, axis)
        if (source.kind === 'slot') reorderSlotTo(card.id, source.slot, commit.target)
        else if (source.kind === 'floating') reorderZoneTo(card.id, source.zone, commit.target)
        announce(`${makeT(locale())('sortedTo')} ${commit.target + 1}`)
        return
      }
      if (next.snap !== null) {
        applyDock(card, next.snap, overlayRect, topClearance)
        return
      }
      applyDrop(card, point, next.target, source, grab, overlayRect)
    }
    const onKey = keyEvent => {
      if (keyEvent.key !== 'Escape') return
      cleanup()
      releaseGhost()
      set({ drag: null })
    }
    window.addEventListener('pointermove', onMoveEvent)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
  }

  let started = false
  let requestRefresh: (force: boolean, targets?: string[]) => Promise<void> = async () => {}
  const start = () => {
    if (started) return () => {}
    started = true
    let disposed = false
    let timer: any = null
    let refreshing = false
    let pendingTargets: Set<string> | null = null
    let waiters: Array<() => void> = []
    const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
    const schedule = () => {
      clearTimer()
      if (disposed || !visible()) return
      const delay = nextRefreshDelay(state.snapshot?.nextDueAt, Date.now())
      timer = setTimeout(() => { void refreshNow(false) }, delay)
    }
    const settleWaiters = () => {
      const pending = waiters
      waiters = []
      for (const done of pending) done()
    }
    const refreshNow = async (force: boolean, targets?: string[]): Promise<void> => {
      if (disposed || !visible()) return
      if (refreshing) {
        if (targets !== undefined && targets.length > 0) {
          pendingTargets = new Set([...(pendingTargets ?? []), ...targets])
          return new Promise<void>(resolve => {
            waiters.push(resolve)
          })
        }
        return
      }
      refreshing = true
      try {
        const payload: Record<string, any> = {}
        if (force) payload.force = true
        if (targets !== undefined && targets.length > 0) payload.metrics = targets
        await loadSnapshot('refresh', Object.keys(payload).length === 0 ? undefined : payload)
      } catch (error: any) {
        if (!disposed) set({ banner: error.message })
      } finally {
        refreshing = false
        schedule()
        if (pendingTargets !== null) {
          const merged = [...pendingTargets]
          pendingTargets = null
          await refreshNow(true, merged)
        }
        settleWaiters()
      }
    }
    const boot = async () => {
      try {
        const [layout, snapshot] = await Promise.all([call('layout'), call('refresh', { locale: locale() })])
        if (disposed) return
        set({ layout: sanitizeLayout(layout.layout), revision: layout.revision, snapshot, ready: true, banner: null })
      } catch (error: any) {
        if (!disposed) set({ banner: error.message, ready: true })
      }
      if (!disposed) {
        void loadDefinitions().catch(error => { if (!disposed) set({ banner: error.message }) })
        schedule()
      }
    }
    void boot()
    const refresh = () => { void refreshNow(false) }
    requestRefresh = (force, targets) => refreshNow(force, targets)
    const onVisibility = () => {
      if (visible() && pendingTargets !== null) {
        const merged = [...pendingTargets]
        pendingTargets = null
        void refreshNow(true, merged)
      } else if (visible()) refresh()
      else clearTimer()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      started = false
      requestRefresh = async () => {}
      clearTimer()
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }

  return {
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
    getSnapshot: () => state,
    start,
    call,
    loadLayout,
    loadSnapshot,
    loadDefinitions,
    mutateLayout,
    announce,
    setSlotLive,
    openCardEditor,
    closeCardEditor,
    beginDrag,
    refresh: (force = false) => {
      void requestRefresh(force === true)
    },
    refreshMetrics: (ids: string[]) => {
      const targets = Array.isArray(ids)
        ? [...new Set(ids.filter(id => typeof id === 'string' && id !== ''))]
        : []
      if (targets.length === 0) return Promise.resolve()
      return requestRefresh(true, targets)
    },
    setTab: (key: string) => { if (state.tab !== key) set({ tab: key }) },
    shouldIgnoreClick: () => Date.now() < suppressClickUntil,
  }
}
