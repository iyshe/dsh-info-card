/** Shared placement constants and anchor helpers (no React or DOM access). */

export const PACKAGE = '@rookie123456/dsh-info-card'
export const ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'composer-dock']
export const CORNERS = ZONES.filter(zone => zone !== 'composer-dock')
export const FLOATING_ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const EDGE_SIDES = ['left', 'right', 'top', 'bottom']
export const SLOT_META = {
  'shell.bottom': { label: 'slotBottom', scope: 'root' },
  'conversation.input.dock': { label: 'slotInputDock', scope: 'session' },
  'conversation.composer.dock': { label: 'slotComposerDock', scope: 'session' },
  'sidebar.footer.action': { label: 'slotSidebarFooter', scope: 'root' },
}
export const SLOT_KEYS = Object.keys(SLOT_META)

export function cardAnchor(card) {
  if (card?.anchor !== undefined && ['floating', 'slot', 'free', 'edge'].includes(card.anchor.kind)) return card.anchor
  if (card?.zone === 'composer-dock') {
    return { kind: 'slot', slot: 'conversation.composer.dock', order: 0, fallback: 'hide' }
  }
  return { kind: 'floating', zone: FLOATING_ZONES.includes(card?.zone) ? card.zone : 'top-right' }
}

export function effectiveAnchor(card, slotLive) {
  const anchor = cardAnchor(card)
  if (anchor.kind !== 'slot') return anchor
  if (slotLive?.[anchor.slot] === true) return anchor
  const fallback = anchor.fallback ?? 'hide'
  if (fallback === 'bottom') return { kind: 'slot', slot: 'shell.bottom', order: anchor.order ?? 0, fallback: 'hide' }
  if (fallback === 'float') {
    return { kind: 'floating', zone: FLOATING_ZONES.includes(card?.zone) ? card.zone : 'top-right' }
  }
  return undefined
}

export function slotOrder(card) {
  const anchor = cardAnchor(card)
  return anchor.kind === 'slot' ? (anchor.order ?? 0) : 0
}

export function sortSlotCards(cards) {
  return [...cards].sort((left, right) => (slotOrder(left) - slotOrder(right)) || 0)
}

/** Drop missing or duplicate card documents before they reach render, drag or save code. */
export function sanitizeCards(cards) {
  if (!Array.isArray(cards)) return []
  const seen = new Set()
  const cleaned = []
  let changed = false
  for (const card of cards) {
    if (card === null || card === undefined || typeof card !== 'object' || typeof card.id !== 'string' || seen.has(card.id)) {
      changed = true
      continue
    }
    seen.add(card.id)
    cleaned.push(card)
  }
  return changed ? cleaned : cards
}

/** Return the same layout unless its card list needs the safety net above. */
export function sanitizeLayout(layout) {
  if (layout === null || layout === undefined || typeof layout !== 'object') return layout
  const cards = sanitizeCards(layout.cards)
  if (cards === layout.cards) return layout
  return { ...layout, cards }
}

/**
 * Reorder one zone's cards among the positions they already occupy. A missing
 * dragged card leaves the list alone instead of replacing a zone slot with
 * `undefined` when a pending mutation is replayed after a revision conflict.
 */
export function reorderZoneCards(cards, zone, zoneOf, cardId, index) {
  const zoneCards = cards.filter(card => zoneOf(card) === zone)
  if (!zoneCards.some(card => card.id === cardId)) return cards
  const ordered = zoneCards.filter(card => card.id !== cardId)
  const moving = zoneCards.filter(card => card.id === cardId)
  ordered.splice(Math.max(0, Math.min(ordered.length, index)), 0, ...moving)
  let cursor = 0
  return cards.map(card => zoneOf(card) === zone ? ordered[cursor++] : card)
}

/** How far the pointer may leave the source container and still count as sorting. */
export const SORT_BUFFER = 24

/**
 * Insertion slot for a pointer inside a strip of cards.
 * Entries are the visible cards in current order; a column compares the
 * vertical midpoint, a row the horizontal one. The dragged card never counts
 * against itself, and the result is clamped to the remaining list.
 */
export function insertionIndex(entries, point, axis: 'row' | 'column' | 'none', draggedId?: string): number {
  const remaining = entries.filter(entry => entry.id !== draggedId)
  const coordinate = axis === 'row' ? point.x : point.y
  let index = 0
  for (const entry of remaining) {
    const middle = axis === 'row'
      ? entry.rect.left + entry.rect.width / 2
      : entry.rect.top + entry.rect.height / 2
    if (coordinate > middle) index += 1
  }
  return Math.max(0, Math.min(remaining.length, index))
}
