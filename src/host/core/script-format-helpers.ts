/** Formatting helpers shared by the QuickJS bootstrap and the Node script runtime. */
import { formatCompact, formatCurrency, formatPercent, toNumber } from './format.ts'

function fail(code: string, field: string, message: string, unconfigured = false) {
  const error: any = new Error(message)
  error.code = code
  error.field = field
  if (unconfigured) error.unconfigured = true
  return error
}

export function formatHelper(kind: string, args: unknown[]) {
  const value = args[0]
  if (kind === 'currency') {
    const symbol = typeof args[1] === 'string' && args[1] !== '' ? args[1] : '¥'
    const formatted = formatCurrency(toNumber(value), symbol)
    if (formatted === undefined) throw fail('invalid-value', 'value', 'currency value must be numeric')
    return formatted
  }
  if (kind === 'compact') {
    const number = toNumber(value)
    if (number === undefined) throw fail('invalid-value', 'value', 'compact value must be numeric')
    return formatCompact(number)
  }
  if (kind === 'percent') {
    const number = toNumber(value)
    if (number === undefined) throw fail('invalid-value', 'value', 'percent value must be numeric')
    return formatPercent(number, typeof args[1] === 'number' ? args[1] : 0)
  }
  if (kind === 'template') {
    const template = typeof args[0] === 'string' ? args[0] : ''
    const fields = args[1] !== null && typeof args[1] === 'object' ? args[1] as Record<string, any> : {}
    if (!template.includes('{value}')) throw fail('invalid-format', 'template', 'template needs a {value} slot')
    const leftover = template.replace(/\{value\}/g, '').replace(/\{limit\}/g, '')
    if (leftover.includes('{') || leftover.includes('}') || template.length > 64) {
      throw fail('invalid-format', 'template', 'template has an unknown placeholder')
    }
    return template.replace(/\{(value|limit)\}/g, (_match, key) => {
      const entry = fields[key]
      if (entry === undefined || entry === null) throw fail('invalid-value', key, `template needs ${key}`)
      return String(entry)
    })
  }
  throw fail('invalid-format', 'kind', `unknown format helper: ${String(kind)}`)
}
