/** Pure card colour and alignment helpers. Size and shape live in placement-presets.ts. */

export function cardCustomStyle(card: any): Record<string, string> {
  const style: Record<string, string> = {}
  if (card?.colors?.background) {
    style['--dsh-ip-card-bg'] = card.colors.background
  }
  // The custom text colour has to reach the readouts too: values use the primary
  // label token and the default bar fill follows it, so map it alongside `color`.
  if (card?.colors?.text) {
    style.color = card.colors.text
    style['--dsw-alias-label-primary'] = card.colors.text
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
