/** Display formatting shared by the Host payload and pure tests. */

/** @param {unknown} input @returns {number|undefined} finite numeric value. */
export function toNumber(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined
  if (typeof input === 'string' && input.trim() !== '') {
    const value = Number(input)
    return Number.isFinite(value) ? value : undefined
  }
  return undefined
}

function grouped(value) {
  const [integer, fraction] = value.split('.')
  return `${Number(integer).toLocaleString('en-US')}.${fraction}`
}

function truncatedCents(value) {
  return (Math.floor(value * 100) / 100).toFixed(2)
}

/**
 * Platform-style currency text: two decimals, grouped digits, positive sub-cent
 * amounts as `<symbol>0.01`, negative magnitudes of at least 0.01.
 * @param {string|number} amount - validated balance.
 * @param {string} symbol - currency symbol.
 * @returns {string|undefined} display text.
 */
export function formatCurrency(amount, symbol = '¥') {
  const value = toNumber(amount)
  if (value === undefined) return undefined
  if (value === 0) return `${symbol}0.00`
  if (value < 0) {
    return `-${symbol}${Math.abs(value) < 0.01 ? '0.01' : grouped(truncatedCents(Math.abs(value)))}`
  }
  if (value < 0.01) return `<${symbol}0.01`
  return `${symbol}${grouped(truncatedCents(value))}`
}

/**
 * Compact magnitude used for tokens, credits and counts.
 * @param {number} value - finite number.
 * @returns {string} e.g. `12.4K`, `1.2M`.
 */
export function formatCompact(value) {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(value))
}

/**
 * @param {number} value - percentage.
 * @param {number} decimals - fraction digits.
 * @returns {string} e.g. `82%`.
 */
export function formatPercent(value, decimals = 0) {
  const digits = Math.min(4, Math.max(0, Math.trunc(decimals)))
  return `${value.toFixed(digits)}%`
}

/**
 * @param {number} timestamp - epoch milliseconds.
 * @param {number} now - reference time.
 * @returns {string} short relative text for popovers.
 */
export function formatAge(timestamp, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h ago`
  return `${Math.round(seconds / 86_400)}d ago`
}