/**
 * Placement presets: the single source of truth for a placement's automatic
 * card size and container behaviour.
 *
 * Explicit card sizes (px / %) are an override and are never adjusted here;
 * only the `auto` axis reads a preset. Keep this module free of React and DOM
 * so the table and the resolver stay trivially testable.
 */

export type PlacementId =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'free'
  | 'shell.bottom'
  | 'conversation.input.dock'
  | 'conversation.composer.dock'
  | 'sidebar.footer.action'
  | 'sidebar.footer.action#rail'
  | 'preview'

export type CardShape = 'rows' | 'inline' | 'pill'
export type AutoWidth = 'fill' | 'content'
export type AutoHeight = 'content'
export type Axis = 'row' | 'column' | 'none'
export type AlignX = 'flex-start' | 'center' | 'flex-end' | 'stretch'
export type AlignY = 'flex-start' | 'center' | 'flex-end'
export type Overflow = 'auto' | 'hidden'
export type Fallback = 'dot' | null

export type PlacementPreset = {
  id: PlacementId
  axis: Axis
  autoWidth: AutoWidth
  autoHeight: AutoHeight
  alignX: AlignX
  alignY: AlignY
  maxHeight: string | null
  overflowX: Overflow
  overflowY: Overflow
  fallback: Fallback
}

export type CardBox = {
  /** `undefined` means auto: the card keeps its intrinsic width. */
  width: string | undefined
  /** `undefined` means auto: the card keeps its content height. */
  height: string | undefined
  explicitWidth: boolean
  explicitHeight: boolean
  shape: CardShape
  /** Alignment applied to the card inside its strip. */
  align: Record<string, string>
}

export type ResolveOptions = {
  /** Definite width used to turn `%` and `fill` into pixels (preview only). */
  referenceWidth?: number
  /** When false, a card shares its row strip with siblings and skips auto margins. */
  single?: boolean
}

/** Every placement gets exactly one preset; the IDs are stable contract keys. */
export const PLACEMENT_IDS: PlacementId[] = [
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'free',
  'shell.bottom',
  'conversation.input.dock',
  'conversation.composer.dock',
  'sidebar.footer.action',
  'sidebar.footer.action#rail',
  'preview',
]

export const PLACEMENT_TOKENS = {
  /** Reference width for `%` and `fill` previews on the cards page. */
  previewWidth: 360,
  /** Width of the collapsed-sidebar dot seat. */
  railWidth: 24,
  /** Minimum height of a pill / inline chip. */
  chipMinHeight: 28,
  /** Viewport caps: cards keep their box, the strip scrolls. */
  barMaxHeight: 'min(45vh, 480px)',
  dockMaxHeight: 'min(40vh, 420px)',
  sidebarMaxHeight: 'min(40vh, 480px)',
  stackMaxHeight: 'calc(100% - var(--dsh-frame-top-clearance, 0px) - 32px)',
} as const

const corner = (id: PlacementId, alignX: AlignX): PlacementPreset => ({
  id,
  axis: 'column',
  autoWidth: 'content',
  autoHeight: 'content',
  alignX,
  alignY: 'flex-start',
  maxHeight: PLACEMENT_TOKENS.stackMaxHeight,
  overflowX: 'hidden',
  overflowY: 'auto',
  fallback: null,
})

/**
 * autoWidth is the only axis that differs by placement today:
 * vertical regions fill the available width, horizontal strips fit content.
 * autoHeight stays content everywhere so an auto card is never collapsed.
 */
export const PLACEMENT_PRESETS: Record<PlacementId, PlacementPreset> = {
  'top-left': corner('top-left', 'flex-start'),
  'top-right': corner('top-right', 'flex-end'),
  'bottom-left': corner('bottom-left', 'flex-start'),
  'bottom-right': corner('bottom-right', 'flex-end'),
  free: {
    id: 'free',
    axis: 'none',
    autoWidth: 'content',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: null,
    overflowX: 'hidden',
    overflowY: 'hidden',
    fallback: null,
  },
  'shell.bottom': {
    id: 'shell.bottom',
    axis: 'row',
    autoWidth: 'content',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: PLACEMENT_TOKENS.barMaxHeight,
    overflowX: 'auto',
    overflowY: 'auto',
    fallback: null,
  },
  'conversation.input.dock': {
    id: 'conversation.input.dock',
    axis: 'column',
    autoWidth: 'fill',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: PLACEMENT_TOKENS.dockMaxHeight,
    overflowX: 'auto',
    overflowY: 'auto',
    fallback: null,
  },
  'conversation.composer.dock': {
    id: 'conversation.composer.dock',
    axis: 'row',
    autoWidth: 'content',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: PLACEMENT_TOKENS.dockMaxHeight,
    overflowX: 'auto',
    overflowY: 'auto',
    fallback: null,
  },
  'sidebar.footer.action': {
    id: 'sidebar.footer.action',
    axis: 'column',
    autoWidth: 'fill',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: PLACEMENT_TOKENS.sidebarMaxHeight,
    overflowX: 'auto',
    overflowY: 'auto',
    fallback: null,
  },
  'sidebar.footer.action#rail': {
    id: 'sidebar.footer.action#rail',
    axis: 'none',
    autoWidth: 'content',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'center',
    maxHeight: null,
    overflowX: 'hidden',
    overflowY: 'hidden',
    fallback: 'dot',
  },
  preview: {
    id: 'preview',
    axis: 'none',
    autoWidth: 'content',
    autoHeight: 'content',
    alignX: 'flex-start',
    alignY: 'flex-start',
    maxHeight: null,
    overflowX: 'hidden',
    overflowY: 'hidden',
    fallback: null,
  },
}

/**
 * Resolve the preset for an anchor. `undefined` (no placement known) and an
 * unavailable session slot both fall back to the preview preset.
 */
export function presetFor(anchor: any, options: { wide?: boolean } = {}): PlacementPreset {
  if (anchor === undefined || anchor === null) return PLACEMENT_PRESETS.preview
  if (anchor.kind === 'floating') {
    if (anchor.zone === 'composer-dock') return PLACEMENT_PRESETS['conversation.composer.dock']
    return PLACEMENT_PRESETS[anchor.zone] ?? PLACEMENT_PRESETS.preview
  }
  if (anchor.kind === 'free') return PLACEMENT_PRESETS.free
  if (anchor.kind === 'slot') {
    if (anchor.slot === 'sidebar.footer.action' && options.wide === false) {
      return PLACEMENT_PRESETS['sidebar.footer.action#rail']
    }
    return PLACEMENT_PRESETS[anchor.slot] ?? PLACEMENT_PRESETS.preview
  }
  return PLACEMENT_PRESETS.preview
}

function px(value: number): string {
  return `${value}px`
}

/**
 * Resolve a card's box for one placement. Only the auto axis consults the
 * preset; an explicit axis is returned exactly as configured.
 */
export function resolveCardBox(card: any, preset: PlacementPreset, options: ResolveOptions = {}): CardBox {
  const width = card?.width
  const height = card?.height
  const widthValue = Number(width?.value)
  const heightValue = Number(height?.value)
  const referenceWidth = options.referenceWidth

  let resolvedWidth: string | undefined
  let explicitWidth = false
  if (width?.unit === 'px' && Number.isFinite(widthValue) && widthValue > 0) {
    resolvedWidth = px(widthValue)
    explicitWidth = true
  } else if (width?.unit === '%' && Number.isFinite(widthValue) && widthValue > 0) {
    explicitWidth = true
    resolvedWidth = referenceWidth !== undefined && referenceWidth > 0
      ? px((widthValue / 100) * referenceWidth)
      : `${widthValue}%`
  } else if (preset.autoWidth === 'fill') {
    resolvedWidth = referenceWidth !== undefined && referenceWidth > 0
      ? px(referenceWidth)
      : '100%'
  }

  let resolvedHeight: string | undefined
  let explicitHeight = false
  if (height?.unit === 'px' && Number.isFinite(heightValue) && heightValue > 0) {
    resolvedHeight = px(heightValue)
    explicitHeight = true
  }

  return {
    width: resolvedWidth,
    height: resolvedHeight,
    explicitWidth,
    explicitHeight,
    shape: cardShape(card, { explicitHeight }),
    align: placementAlign(card, preset, options),
  }
}

/**
 * Shape belongs to the card, never to the placement:
 * - inline layout is always a capsule;
 * - an explicit height turns a rows card into a rows box (not a giant pill);
 * - an auto-height rows card with one metadata item stays a pill.
 */
export function cardShape(card: any, options: { explicitHeight?: boolean } = {}): CardShape {
  if (card?.layout === 'inline') return 'inline'
  if (options.explicitHeight === true) return 'rows'
  return (card?.metrics?.length ?? 0) === 1 ? 'pill' : 'rows'
}

/**
 * Map the card's alignment onto the strip axis:
 * - row strips place the card horizontally with auto margins and vertically with align-self;
 * - column strips use align-self horizontally and auto margins vertically.
 * Per-card auto margins only make sense when the card is alone; with siblings
 * the cards stay in source order and use the preset's alignment.
 */
export function placementAlign(card: any, preset: PlacementPreset, options: { single?: boolean } = {}): Record<string, string> {
  const style: Record<string, string> = {}
  const x = card?.align?.horizontal
  const y = card?.align?.vertical

  if (preset.axis === 'row') {
    const vertical = y === 'top' ? 'flex-start' : y === 'bottom' ? 'flex-end' : y === 'center' ? 'center' : preset.alignY
    style.alignSelf = vertical
    if (options.single === false) return style
    const horizontal = x === 'left' ? 'flex-start' : x === 'right' ? 'flex-end' : x === 'center' ? 'center' : preset.alignX
    if (horizontal === 'flex-start') style.marginInlineEnd = 'auto'
    else if (horizontal === 'flex-end') style.marginInlineStart = 'auto'
    else if (horizontal === 'center') {
      style.marginInlineStart = 'auto'
      style.marginInlineEnd = 'auto'
    }
    return style
  }

  if (preset.axis === 'column') {
    const horizontal = x === 'left' ? 'flex-start' : x === 'right' ? 'flex-end' : x === 'center' ? 'center' : preset.alignX
    if (horizontal !== 'stretch') style.alignSelf = horizontal
    const vertical = y === 'top' ? 'flex-start' : y === 'bottom' ? 'flex-end' : y === 'center' ? 'center' : preset.alignY
    if (vertical === 'flex-end') style.marginBlockStart = 'auto'
    else if (vertical === 'center') {
      style.marginBlockStart = 'auto'
      style.marginBlockEnd = 'auto'
    }
  }

  return style
}

const PLACEMENT_LABEL_KEYS: Record<PlacementId, string> = {
  'top-left': 'zoneTopLeft',
  'top-right': 'zoneTopRight',
  'bottom-left': 'zoneBottomLeft',
  'bottom-right': 'zoneBottomRight',
  free: 'freePosition',
  'shell.bottom': 'slotBottom',
  'conversation.input.dock': 'slotInputDock',
  'conversation.composer.dock': 'slotComposerDock',
  'sidebar.footer.action': 'slotSidebarFooter',
  'sidebar.footer.action#rail': 'presetSidebarRail',
  preview: 'preview',
}

/** Human explanation of an auto preset for the card editor, limited to the auto axes. */
export function describePreset(
  preset: PlacementPreset,
  t: (key: string) => string,
  axes: { width?: boolean; height?: boolean } = {},
): string {
  const widthKey = preset.autoWidth === 'fill' ? 'autoFillWidth' : 'autoContentWidth'
  const parts: string[] = []
  if (axes.width !== false) parts.push(t(widthKey))
  if (axes.height !== false) parts.push(t('autoContentHeight'))
  return `${t('autoPreset')} — ${t(PLACEMENT_LABEL_KEYS[preset.id])}: ${parts.join(' × ')}`
}