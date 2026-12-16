/** Metadata display forms and the gauge-size vocabulary shared by host code. */

export const DISPLAY_TYPES = ['text', 'badge', 'bar', 'gauge', 'switch'] as const
export const GAUGE_SIZES = ['mini', 'small', 'default', 'large'] as const
export const DEFAULT_GAUGE_SIZE = 'small'

/** @param {unknown} value @returns {boolean} */
export function isGaugeSize(value) {
  return typeof value === 'string' && (GAUGE_SIZES as readonly string[]).includes(value)
}
