/** Shared snapshot/layout store (polling, layout revisions, drag state). */
import { SLOT_KEYS, cardAnchor, effectiveAnchor, sortSlotCards } from './constants.ts'

export function createStore(ctx: any): any {
  let state: Record<string, any> = {
    snapshot: null, layout: null, definitions: null, revision: 0,
    banner: null, announcement: '', dragging: null, ready: false, slotLive: {}, drag: null,
    tab: 'metrics',
  }
  const listeners = new Set<() => void>()
  let saveTimer: any = null
  let pendingMutation: any = null
  let retries = 0
  let suppressClickUntil = 0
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
    set({ layout: value.layout, revision: value.revision })
  }

  const loadSnapshot = async (endpoint: string, payload?: any) => {
    const value = await call(endpoint, { locale: locale(), ...(payload ?? {}) })
    set({ snapshot: value, banner: null })
    if (value.revision !== undefined && value.revision !== state.revision) {
      await loadLayout()
    }
    return value
  }

  const loadDefinitions = async () => {
    const value = await call('definitions')
    set({ definitions: value })
    return value
  }

  const flush = async () => {
    const layout = state.layout
    if (layout === null) return
    try {
      const value = await call('layout/save', { revision: state.revision, layout })
      if (value.conflict === true) {
        set({ layout: value.layout, revision: value.revision })
        if (pendingMutation !== null && retries < 1) {
          retries += 1
          const replayed = pendingMutation(value.layout)
          set({ layout: replayed })
          saveTimer = setTimeout(flush, 50)
          return
        }
        pendingMutation = null
        retries = 0
        return
      }
      set({ layout: value.layout, revision: value.revision })
      pendingMutation = null
      retries = 0
    } catch (error) {
      set({ banner: error.message })
    }
  }

  const mutateLayout = mutator => {
    if (state.layout === null) return
    const next = mutator(state.layout)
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
      const ids = current.cards.filter(card => zoneOf(card) === zone).map(card => card.id).filter(id => id !== cardId)
      ids.splice(Math.max(0, Math.min(ids.length, index)), 0, cardId)
      let cursor = 0
      return { ...current, cards: current.cards.map(card => zoneOf(card) === zone ? current.cards.find(entry => entry.id === ids[cursor++]) : card) }
    })
  }

  const applyDrop = (card, pointer, targetSlot, source, grab, overlayRect) => {
    if (targetSlot !== undefined) {
      if (source.kind === 'slot' && source.slot === targetSlot) {
        const probe = document.querySelector(`[data-info-card-probe="${targetSlot}"]`)
        const container = probe?.parentElement
        let index = 0
        if (container !== undefined && container !== null) {
          for (const element of [...container.querySelectorAll('[data-info-card]')]) {
            if (element.getAttribute('data-info-card') === card.id) continue
            const rect = element.getBoundingClientRect()
            if (pointer.x > rect.left + rect.width / 2) index += 1
          }
        }
        reorderSlotTo(card.id, targetSlot, index)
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
      const stack = document.querySelector(`.dsh-ip-stack[data-zone="${source.zone}"]`)
      const rect = stack?.getBoundingClientRect()
      if (rect !== undefined && rect !== null && insideRect(pointer.x, pointer.y, rect)) {
        let index = 0
        for (const element of [...stack.querySelectorAll('[data-info-card]')]) {
          if (element.getAttribute('data-info-card') === card.id) continue
          const cardRect = element.getBoundingClientRect()
          if (pointer.y > cardRect.top + cardRect.height / 2) index += 1
        }
        reorderZoneTo(card.id, source.zone, index)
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
    const cardRect = cardElement?.getBoundingClientRect()
    const overlay = document.querySelector('[data-shell-overlay]')
    const overlayRect = overlay?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
    const grab = cardRect ? { x: event.clientX - cardRect.left, y: event.clientY - cardRect.top } : { x: 0, y: 0 }
    const start = { x: event.clientX, y: event.clientY }
    const label = card.label ?? card.id
    let active = false
    let ghost
    const ensureGhost = () => {
      if (ghost !== undefined || cardElement === undefined || cardRect === undefined) return
      const clone = cardElement.cloneNode(true)
      clone.removeAttribute('data-info-card')
      clone.setAttribute('aria-hidden', 'true')
      clone.classList.add('dsh-ip-ghostcard')
      Object.assign(clone.style, {
        position: 'fixed', margin: '0', zIndex: '60', pointerEvents: 'none', opacity: '0.96',
        width: `${cardRect.width}px`, height: `${cardRect.height}px`,
        left: `${cardRect.left}px`, top: `${cardRect.top}px`,
      })
      document.body.appendChild(clone)
      ghost = clone
      cardElement.classList.add('dsh-ip-card-source')
    }
    const moveGhost = (x, y) => {
      if (ghost === undefined) return
      ghost.style.left = `${x - grab.x}px`
      ghost.style.top = `${y - grab.y}px`
    }
    const releaseGhost = () => {
      if (ghost !== undefined) { ghost.remove(); ghost = undefined }
      cardElement?.classList.remove('dsh-ip-card-source')
    }
    const onMoveEvent = moveEvent => {
      if (!active && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 5) return
      if (!active) {
        active = true
        ensureGhost()
      }
      moveGhost(moveEvent.clientX, moveEvent.clientY)
      const rects = slotRects()
      set({
        drag: {
          cardId: card.id, label, x: moveEvent.clientX, y: moveEvent.clientY, active: true,
          source, rects, target: hitSlot(moveEvent.clientX, moveEvent.clientY, rects),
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
      const rects = slotRects()
      const target = hitSlot(upEvent.clientX, upEvent.clientY, rects)
      set({ drag: null })
      applyDrop(card, { x: upEvent.clientX, y: upEvent.clientY }, target, source, grab, overlayRect)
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
  const start = () => {
    if (started) return () => {}
    started = true
    let disposed = false
    const boot = async () => {
      try {
        const [layout, snapshot] = await Promise.all([call('layout'), call('refresh', { locale: locale() })])
        if (disposed) return
        set({ layout: layout.layout, revision: layout.revision, snapshot, ready: true, banner: null })
      } catch (error) {
        if (!disposed) set({ banner: error.message, ready: true })
      }
    }
    void boot()
    const poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      void loadSnapshot('snapshot').catch(error => set({ banner: error.message }))
    }, 30_000)
    const refresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      void loadSnapshot('refresh').catch(() => {})
    }
    const onVisibility = () => { if (document.visibilityState === 'visible') refresh() }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      started = false
      clearInterval(poll)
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
    beginDrag,
    setTab: (key: string) => { if (state.tab !== key) set({ tab: key }) },
    shouldIgnoreClick: () => Date.now() < suppressClickUntil,
  }
}
