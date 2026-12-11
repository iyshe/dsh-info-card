/** Pure card sizing, color and alignment helpers. */

export function cardWidthStyle(card: any) {
  const width = card?.width
  if (width === undefined || width.unit === 'auto') return undefined
  return width.unit === 'px' ? `${width.value}px` : `${width.value}%`
}

export function cardCustomStyle(card: any): Record<string, string> {
  const style: Record<string, string> = {}
  if (card?.colors?.background) {
    style['--dsh-ip-card-bg'] = card.colors.background
    style['--dsh-ip-glow'] = card.colors.background
  }
  if (card?.colors?.text) {
    style.color = card.colors.text
    style['--dsw-alias-label-secondary'] = `color-mix(in srgb, ${card.colors.text} 78%, transparent)`
    style['--dsw-alias-brand-primary'] = card.colors.text
  }
  return style
}

export const ALIGN_X = { left: 'flex-start', center: 'center', right: 'flex-end' }
export const ALIGN_Y = { top: 'flex-start', center: 'center', bottom: 'flex-end' }

export const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

export function colorValueOrEmpty(value: unknown) {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : ''
}
