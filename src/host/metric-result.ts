/** Platform-neutral metric result builders shared by the script read pipeline. */
import { DEFAULT_GAUGE_SIZE, isGaugeSize } from './core/display.ts'

const DISPLAY_TYPES = new Set(['text', 'badge', 'bar', 'gauge', 'switch'])
const COLOR_NAMES = new Set(['default', 'primary', 'secondary', 'danger', 'warn', 'success'])
const COLOR_ALIASES: Record<string, string> = {
  error: 'danger',
  warning: 'warn',
}
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

export const UNCONFIGURED_CODES = new Set([
  'missing-param',
  'missing-env',
  'missing-credential',
  'missing-credentials',
  'unknown-param',
  'unknown-platform',
  'unknown-arg',
  'missing-arg',
  'account-service-missing',
])

export function displayType(def) {
  return DISPLAY_TYPES.has(def?.display?.type) ? def.display.type : 'text'
}

export function gaugeSizeOf(def) {
  return isGaugeSize(def?.display?.size) ? def.display.size : DEFAULT_GAUGE_SIZE
}

export function displayOf(def) {
  const type = displayType(def)
  return type === 'gauge' ? { type, size: gaugeSizeOf(def) } : { type }
}

function invalidResult(message) {
  const error: any = new Error(message)
  error.code = 'invalid-result'
  error.field = 'script'
  return error
}

/** Validate the display value returned by a metadata value script. */
export function validateDisplayValue(def, value) {
  const type = displayType(def)
  if (type === 'switch') {
    if (typeof value === 'boolean') return value
    throw invalidResult('a switch script must return a boolean')
  }
  if (type === 'bar' || type === 'gauge') {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) return value
    throw invalidResult(`a ${type} script must return a finite number within 0..1`)
  }
  if (typeof value === 'string') return value
  throw invalidResult(`${type} scripts must return a string`)
}

/** Accept a semantic theme name or a hex color; anything else means default. */
export function normalizeColor(value) {
  if (typeof value !== 'string') return undefined
  const name = COLOR_ALIASES[value] ?? value
  if (COLOR_NAMES.has(name)) return name
  if (HEX_COLOR.test(value)) return value
  return undefined
}

export function isUnconfiguredError(error) {
  return error?.unconfigured === true || UNCONFIGURED_CODES.has(error?.code)
}

/**
 * A neutral metric carrying a status and no display value.
 * @param {Record<string, any>} def
 * @param {string} status
 * @param {number | null} at
 * @param {Record<string, any>} [extra]
 */
export function blank(def: any, status: string, at: number | null, extra?: Record<string, any>) {
  return {
    id: def.id,
    label: def.label,
    platform: def.platform,
    display: displayOf(def),
    status,
    fetchedAt: at,
    ...(def?.live === undefined ? {} : { live: def.live }),
    ...extra,
  }
}

/** Mark every definition unconfigured with a shared reason. */
export function unconfigured(defs: any[], reason: string, at: number) {
  const map = new Map()
  for (const def of defs) map.set(def.id, blank(def, 'unconfigured', at, { reason }))
  return map
}

/** Mark every definition failed with the same error. */
export function failed(defs: any[], error: { code?: string, message?: string }, at: number) {
  const map = new Map()
  for (const def of defs) {
    map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'error', message: error.message ?? 'script failed' } }))
  }
  return map
}

/** A built-in live entry rendered by the client using local time. */
export function liveMetric(def, at) {
  return { ...blank(def, 'ok', at), live: def.live }
}

export function okMetric(def, value, color, at) {
  return {
    ...blank(def, 'ok', at),
    value,
    ...(color === undefined ? {} : { color }),
  }
}
