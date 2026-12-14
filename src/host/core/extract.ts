/** Declarative extraction and display shaping for one metric. */
import { getPath, parsePath } from './path.ts'
import { formatCompact, formatCurrency, formatPercent, toNumber } from './format.ts'

/** A rejection carrying a stable code and the field that caused it. */
export class ExtractError extends Error {
  code: string
  field: string
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code: string, field: string, message: string) {
    super(message)
    this.code = code
    this.field = field
  }
}

const PATH_FIELDS = ['value', 'limit', 'currency', 'resetsAt', 'direction']

/** @type {Record<string, 'up'|'down'|'flat'>} */
const NAMED_DIRECTIONS = {
  up: 'up',
  rise: 'up',
  rising: 'up',
  gain: 'up',
  down: 'down',
  fall: 'down',
  falling: 'down',
  loss: 'down',
  flat: 'flat',
  unchanged: 'flat',
  steady: 'flat',
}

/**
 * Map a resolved direction value onto `up`, `down` or `flat`. Unknown values
 * yield no direction, so a metric keeps its default styling.
 * @param {unknown} value
 * @returns {'up'|'down'|'flat'|undefined}
 */
export function normalizeDirection(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    return value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(NAMED_DIRECTIONS, text)) return NAMED_DIRECTIONS[text]
  const numeric = Number(text.replace(/[%\s]/g, '').replace(/^\+/, ''))
  if (!Number.isFinite(numeric) || text === '') return undefined
  return numeric > 0 ? 'up' : numeric < 0 ? 'down' : 'flat'
}

/**
 * Read the declared fields out of a decoded response.
 * @param {Record<string, any>} def - metric definition.
 * @param {unknown} raw - decoded JSON response.
 * @returns {{value: unknown, limit: unknown, currency: unknown, resetsAt: unknown, link?: string}}
 */
export function extractFields(def, raw) {
  const extract = def.extract ?? {}
  const parsed = {}
  for (const field of PATH_FIELDS) {
    const expression = extract[field]
    if (expression === undefined) continue
    const segments = parsePath(expression)
    if (segments === null) throw new ExtractError('invalid-path', `extract.${field}`, `invalid path: ${expression}`)
    parsed[field] = segments
  }
  const pick = field => {
    const segments = parsed[field]
    if (segments === undefined) return undefined
    const result = getPath(raw, segments)
    if (!result.found) throw new ExtractError('invalid-path', `extract.${field}`, `path not found: ${extract[field]}`)
    return result.value
  }
  let value = pick('value')
  if (extract.derive === 'sum') {
    if (!Array.isArray(value)) throw new ExtractError('invalid-value', 'extract.value', 'sum requires an array at the value path')
    const numbers = value.map(toNumber)
    if (numbers.some(number => number === undefined)) {
      throw new ExtractError('invalid-value', 'extract.value', 'sum requires numeric array members')
    }
    value = numbers.reduce((total, number) => total + number, 0)
  }
  return {
    value,
    limit: pick('limit'),
    currency: pick('currency'),
    resetsAt: pick('resetsAt'),
    direction: pick('direction'),
    link: def.link?.url,
  }
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (['true', '1', 'on', 'yes'].includes(lower)) return true
    if (['false', '0', 'off', 'no', ''].includes(lower)) return false
  }
  return undefined
}

/**
 * Render a text readout template. Only `{value}` and `{limit}` are allowed;
 * a missing source field is a failure, never an empty string or a zero.
 * @param {string} template
 * @param {Record<string, unknown>} fields
 */
function renderTextTemplate(template, fields) {
  return template.replace(/\{(value|limit)\}/g, (_match, key) => {
    const value = fields[key]
    if (value === undefined || value === null) {
      throw new ExtractError('invalid-value', key === 'limit' ? 'extract.limit' : 'extract.value', `template needs ${key}`)
    }
    return String(value)
  })
}

function currencySymbol(def, fields) {
  const code = String(fields.currency ?? def.format?.currency ?? 'CNY').toUpperCase()
  if (def.format?.symbol === '¥' || def.format?.symbol === '$') return def.format.symbol
  return code === 'USD' ? '$' : '¥'
}

/**
 * Shape one metric for the panel payload.
 * @param {Record<string, any>} def - metric definition.
 * @param {{value?: unknown, limit?: unknown, currency?: unknown, resetsAt?: unknown, link?: string}} fields
 * @param {number} fetchedAt - epoch milliseconds.
 * @returns {Record<string, unknown>} client-safe metric.
 */
export function finalizeMetric(def, fields, fetchedAt) {
  const kind = def.format?.kind ?? 'text'
  const display = def.display ?? { type: 'text' }
  const direction = normalizeDirection(fields.direction)
  const base = {
    id: def.id,
    label: def.label,
    platform: def.platform,
    kind,
    display,
    format: def.format ?? {},
    fetchedAt,
    ...(direction === undefined ? {} : { direction }),
    ...(fields.link === undefined ? {} : { link: { url: fields.link } }),
  }

  if (kind === 'link') {
    return {
      ...base,
      status: 'link',
      text: 'link',
      link: fields.link ? { url: fields.link } : undefined,
      fetchedAt,
    }
  }

  if (kind === 'percent') {
    const used = toNumber(fields.value)
    const limit = toNumber(fields.limit)
    if (used === undefined) throw new ExtractError('invalid-value', 'extract.value', 'value is not numeric')
    let percent
    if (def.extract?.derive === 'remainingPercent') {
      if (limit === undefined || limit === 0) throw new ExtractError('invalid-value', 'extract.limit', 'limit is missing or zero')
      percent = ((limit - used) / limit) * 100
    } else {
      if (limit === undefined || limit === 0) throw new ExtractError('invalid-value', 'extract.limit', 'limit is missing or zero')
      percent = (used / limit) * 100
    }
    const decimals = Number.isInteger(display.options?.decimals) ? display.options.decimals : 0
    return {
      ...base,
      status: 'ok',
      value: used,
      limit,
      percent: Math.max(0, Math.min(100, percent)),
      percentRaw: percent,
      text: formatPercent(Math.max(0, percent), decimals),
      resetsAt: fields.resetsAt ?? undefined,
      fetchedAt,
    }
  }

  if (kind === 'boolean') {
    const value = toBoolean(fields.value)
    if (value === undefined) throw new ExtractError('invalid-value', 'extract.value', 'value is not boolean')
    return { ...base, status: 'ok', value, text: value ? 'on' : 'off', fetchedAt }
  }

  if (kind === 'text') {
    if (fields.value === undefined || fields.value === null) {
      throw new ExtractError('invalid-value', 'extract.value', 'value is missing')
    }
    const text = (typeof def.format?.template === 'string'
      ? renderTextTemplate(def.format.template, fields)
      : String(fields.value)).trim()
    return { ...base, status: 'ok', value: fields.value, text, fetchedAt }
  }

  const numeric = toNumber(fields.value)
  if (numeric === undefined) throw new ExtractError('invalid-value', 'extract.value', 'value is not numeric')
  const limit = toNumber(fields.limit)
  const derive = def.extract?.derive ?? 'value'
  let text
  if (kind === 'currency') {
    text = formatCurrency(numeric, currencySymbol(def, fields))
  } else if (derive === 'remaining' && limit !== undefined) {
    text = formatCompact(limit - numeric)
  } else {
    text = formatCompact(numeric)
  }
  if (def.format?.unit && kind !== 'currency') text = `${text} ${def.format.unit}`
  return {
    ...base,
    status: 'ok',
    value: numeric,
    limit,
    text,
    fetchedAt,
  }
}
