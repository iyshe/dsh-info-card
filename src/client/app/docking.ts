/** Window-edge docking geometry (no React or DOM access). */

export type EdgeSide = 'left' | 'right' | 'top' | 'bottom'
export type HorizontalDock = 'left' | 'right' | null
export type VerticalDock = 'top' | 'bottom' | null

export type DockState = {
  horizontal: HorizontalDock
  vertical: VerticalDock
}

export type Rect = {
  left: number
  top: number
  right: number
  bottom: number
  width?: number
  height?: number
}

export type DockResult = DockState & {
  snapped: boolean
  left: number
  top: number
  width: number
  height: number
}

/** Distance from a frame edge to a docked position. */
export const DOCK_INSET = 16
/** Thickness of the visible dock band drawn just outside the 16px dock line. */
export const EDGE_ZONE = 8
/** Extra travel toward an edge needed when the border already starts inside the trigger range. */
export const EDGE_ARM = 4
/** How far the snapped border can be pulled inward before the axis releases. */
export const EDGE_RELEASE = 10

export const EMPTY_DOCK_STATE: DockState = { horizontal: null, vertical: null }

const HORIZONTAL_EDGES: Array<'left' | 'right'> = ['left', 'right']
const VERTICAL_EDGES: Array<'top' | 'bottom'> = ['top', 'bottom']

function widthOf(rect: Rect): number {
  return rect.width ?? rect.right - rect.left
}

function heightOf(rect: Rect): number {
  return rect.height ?? rect.bottom - rect.top
}

/** Signed distance from the card border to a frame edge; negative means it crossed the edge. */
export function edgeDistance(
  side: EdgeSide,
  input: { frame: Rect; card: Rect; topClearance?: number },
): number {
  const { frame, card } = input
  const topLine = frame.top + (input.topClearance ?? 0)
  if (side === 'left') return card.left - frame.left
  if (side === 'right') return frame.right - card.right
  if (side === 'top') return card.top - topLine
  return frame.bottom - card.bottom
}

/**
 * Infer the docking axes a drag starts with. Only a single-edge card keeps its
 * edge; pulling a card out of a corner or another region starts unanchored.
 */
export function dockStateOf(anchor: any): DockState {
  if (anchor?.kind === 'edge') {
    if (anchor.edge === 'left' || anchor.edge === 'right') {
      return { horizontal: anchor.edge, vertical: null }
    }
    if (anchor.edge === 'top' || anchor.edge === 'bottom') {
      return { horizontal: null, vertical: anchor.edge }
    }
  }
  return { ...EMPTY_DOCK_STATE }
}

type Candidate<T extends string> = { side: T; distance: number; triggered: boolean }

/** Sides whose card border is already within the dock trigger range (the dock line is the threshold). */
export function sidesInDockRange(input: {
  frame: Rect
  card: Rect
  topClearance?: number
}): EdgeSide[] {
  return (['left', 'right', 'top', 'bottom'] as EdgeSide[])
    .filter(side => Math.abs(edgeDistance(side, input)) <= DOCK_INSET)
}

function chooseEdge<T extends string>(
  prior: T | null,
  distances: Record<T, number>,
  order: T[],
  blocked: ReadonlySet<string>,
): Candidate<T> | null {
  let best: Candidate<T> | null = null
  for (const side of order) {
    const signed = distances[side]
    const triggered = !blocked.has(side) && signed <= DOCK_INSET
    const held = side === prior && signed <= DOCK_INSET + EDGE_RELEASE
    if (!triggered && !held) continue
    const distance = Math.abs(signed)
    if (
      best === null
      || distance < best.distance
      || (distance === best.distance && side === prior)
    ) {
      best = { side, distance, triggered }
    }
  }
  return best
}

/**
 * Resolve a card rectangle to its docked axes and snapped frame position.
 * Only the card's outer borders are compared with the frame; no pointer
 * coordinate or drop target participates.
 */
export function resolveDock(input: {
  frame: Rect
  card: Rect
  topClearance?: number
  state?: DockState
  blocked?: readonly string[]
}): DockResult {
  const { frame, card } = input
  const topClearance = input.topClearance ?? 0
  const prior = input.state ?? EMPTY_DOCK_STATE
  const width = widthOf(card)
  const height = heightOf(card)
  const topLine = frame.top + topClearance
  const bottomLine = frame.bottom

  const blocked = new Set(input.blocked ?? [])
  let horizontal = chooseEdge<'left' | 'right'>(
    prior.horizontal,
    {
      left: edgeDistance('left', { frame, card, topClearance }),
      right: edgeDistance('right', { frame, card, topClearance }),
    },
    HORIZONTAL_EDGES,
    blocked,
  )
  let vertical = chooseEdge<'top' | 'bottom'>(
    prior.vertical,
    {
      top: edgeDistance('top', { frame, card, topClearance }),
      bottom: edgeDistance('bottom', { frame, card, topClearance }),
    },
    VERTICAL_EDGES,
    blocked,
  )
  // Entering a new edge docks that edge; a perpendicular edge that is only
  // being held from earlier must not keep a stale corner alive.
  if (horizontal !== null && vertical !== null) {
    if (horizontal.triggered && !vertical.triggered) vertical = null
    else if (vertical.triggered && !horizontal.triggered) horizontal = null
  }

  const horizontalSide = horizontal?.side ?? null
  const verticalSide = vertical?.side ?? null
  const left = horizontalSide === 'left'
    ? frame.left + DOCK_INSET
    : horizontalSide === 'right'
      ? frame.right - DOCK_INSET - width
      : card.left
  const top = verticalSide === 'top'
    ? topLine + DOCK_INSET
    : verticalSide === 'bottom'
      ? bottomLine - DOCK_INSET - height
      : card.top

  return {
    horizontal: horizontalSide,
    vertical: verticalSide,
    snapped: horizontalSide !== null || verticalSide !== null,
    left,
    top,
    width,
    height,
  }
}

/**
 * Clamp the free-axis coordinate so the card stays inside the visible frame.
 * The stored anchor is left untouched; a too-small viewport keeps the safe
 * start of the free axis instead of shrinking the card.
 */
export function clampFreeCoordinate(input: {
  edge: EdgeSide
  frame: Rect
  cardWidth: number
  cardHeight: number
  topClearance?: number
  value: number
}): number {
  const { edge, frame, cardWidth, cardHeight, value } = input
  const topClearance = input.topClearance ?? 0
  if (edge === 'left' || edge === 'right') {
    const min = frame.top + topClearance
    const max = frame.bottom - cardHeight
    return Math.max(min, Math.min(Math.max(min, max), value))
  }
  const min = frame.left
  const max = frame.right - cardWidth
  return Math.max(min, Math.min(Math.max(min, max), value))
}

/** CSS offsets for a single-edge anchor, clamped to the measured frame when available. */
export function edgeDockStyle(input: {
  edge: EdgeSide
  value: number
  frame?: Rect
  cardWidth?: number
  cardHeight?: number
  topClearance?: number
}): Record<string, number | string> {
  const { edge, value, frame } = input
  const measured = frame !== undefined && input.cardWidth !== undefined && input.cardHeight !== undefined
  const free = measured
    ? clampFreeCoordinate({
        edge,
        frame,
        cardWidth: input.cardWidth,
        cardHeight: input.cardHeight,
        topClearance: input.topClearance,
        value,
      })
    : value
  if (edge === 'left' || edge === 'right') return { [edge]: DOCK_INSET, top: free }
  if (edge === 'top') {
    return {
      top: 'calc(var(--dsh-frame-top-clearance, 0px) + 16px)',
      left: free,
    }
  }
  return { bottom: DOCK_INSET, left: free }
}
