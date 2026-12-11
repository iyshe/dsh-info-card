/** Shared placement constants and anchor helpers (no React or DOM access). */

export const PACKAGE = '@local/dsh-info-card'
export const ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'composer-dock']
export const CORNERS = ZONES.filter(zone => zone !== 'composer-dock')
export const FLOATING_ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const SLOT_META = {
  'shell.bottom': { label: 'slotBottom', scope: 'root' },
  'conversation.input.dock': { label: 'slotInputDock', scope: 'session' },
  'conversation.composer.dock': { label: 'slotComposerDock', scope: 'session' },
  'sidebar.footer.action': { label: 'slotSidebarFooter', scope: 'root' },
}
export const SLOT_KEYS = Object.keys(SLOT_META)

export function cardAnchor(card) {
  if (card?.anchor !== undefined && ['floating', 'slot', 'free'].includes(card.anchor.kind)) return card.anchor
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
