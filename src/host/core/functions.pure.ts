/** Pure functions: no I/O, safe to evaluate on the host and (for live values) in the browser. */
import { createHash, createHmac } from 'node:crypto'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : undefined
  if (typeof value === 'number') {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date : undefined
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date : undefined
  }
  return undefined
}

/**
 * Format one instant with a token subset (local time).
 * @param {unknown} value - Date, epoch milliseconds or ISO string.
 * @param {string} [format]
 * @returns {string}
 */
export function formatTime(value: unknown, format = 'HH:mm') {
  const date = toDate(value)
  if (date === undefined) return ''
  const tokens: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    MM: pad(date.getMonth() + 1),
    DD: pad(date.getDate()),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
  }
  return String(format).replace(/YYYY|MM|DD|HH|mm|ss/g, token => tokens[token])
}

/** @returns {number} */
export function now() {
  return Date.now()
}

/** @param {unknown} value @returns {string} */
function textOf(value: unknown) {
  if (value === undefined || value === null) return ''
  return String(value)
}

/** @param {unknown} value @returns {string} */
export function md5(value: unknown) {
  return createHash('md5').update(textOf(value)).digest('hex')
}

/** @param {unknown} value @returns {string} */
export function sha256(value: unknown) {
  return createHash('sha256').update(textOf(value)).digest('hex')
}

/** @param {unknown} key @param {unknown} value @param {string} [algorithm] @returns {string} */
export function hmac(key: unknown, value: unknown, algorithm = 'sha256') {
  return createHmac(algorithm, textOf(key)).update(textOf(value)).digest('hex')
}

/** @param {unknown} value @returns {string} */
export function base64(value: unknown) {
  return Buffer.from(textOf(value), 'utf8').toString('base64')
}

/** @param {unknown} value @returns {string} */
export function urlencode(value: unknown) {
  return encodeURIComponent(textOf(value))
}

/** @param {unknown} value @returns {string[]} */
function listOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(textOf)
  if (value === undefined || value === null || value === '') return []
  return textOf(value).split(',').map(entry => entry.trim()).filter(entry => entry !== '')
}

/** @param {unknown} value @returns {string[]} */
export function sort(value: unknown) {
  return listOf(value).sort()
}

/** @param {unknown} value @param {string} [separator] @returns {string} */
export function join(value: unknown, separator = ',') {
  return listOf(value).join(separator)
}

/** @param {unknown} values @returns {number} */
export function sum(values: unknown[]) {
  let total = 0
  for (const value of values) {
    const number = toNumber(value)
    if (number === undefined) throw Object.assign(new Error('sum expects numbers'), { code: 'invalid-value' })
    total += number
  }
  return total
}

/** @param {unknown} min @param {unknown} max @returns {number} */
export function randomInt(min: unknown, max: unknown) {
  const low = Math.ceil(Number(min))
  const high = Math.floor(Number(max))
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) {
    throw Object.assign(new Error('randomInt needs an integer range with min <= max'), { code: 'invalid-value' })
  }
  return low + Math.floor(Math.random() * (high - low + 1))
}

/** @param {unknown} value @returns {number|undefined} */
export function toNumber(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value.trim())
    return Number.isFinite(number) ? number : undefined
  }
  if (typeof value === 'boolean') return value ? 1 : 0
  return undefined
}

/** @param {unknown} value @returns {string} */
export function toText(value: unknown) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** @param {unknown} value @returns {boolean|undefined} */
export function toBoolean(value: unknown) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (['true', '1', 'on', 'yes'].includes(lower)) return true
    if (['false', '0', 'off', 'no', ''].includes(lower)) return false
  }
  return undefined
}
