/** Pure guest helpers shared with the Node script runtime. */

const NUMBER_SOURCE = '(?<![A-Za-z0-9_.])[+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?|(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?'
const ESCAPE_SOURCE = '[.*+?^${}()|[\\]\\\\]'
const ESCAPE_REPLACEMENT = '\\$&'

export function guestError(name: string, message: string) {
  const error: any = new Error(message)
  error.name = name
  error.code = name
  return error
}

export function guestMaybeNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value)
    if (Number.isFinite(number)) return number
  }
  return undefined
}

export function guestNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value.trim())
    if (Number.isFinite(number)) return number
  }
  if (typeof value === 'boolean') return value ? 1 : 0
  throw guestError('invalid-value', 'the value is not a number')
}

export function guestText(value: unknown) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') {
    try { return JSON.stringify(value) } catch { return String(value) }
  }
  return String(value)
}

export function guestBoolean(value: unknown) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase()
    if (['true', '1', 'on', 'yes'].includes(text)) return true
    if (['false', '0', 'off', 'no', ''].includes(text)) return false
  }
  throw guestError('invalid-value', 'the value is not a boolean')
}

export function guestExtract(root: any, segments: any[], path: string) {
  let current = root
  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current) || segment >= current.length) throw guestError('invalid-path', `path not found: ${path}`)
      current = current[segment]
    } else if (segment !== null && typeof segment === 'object') {
      if (!Array.isArray(current)) throw guestError('invalid-path', `path not found: ${path}`)
      const selector = segment.select
      let match
      for (const entry of current) {
        if (entry === null || typeof entry !== 'object') continue
        if (String(entry[selector.field]) === selector.value) {
          match = entry
          break
        }
      }
      if (match === undefined) throw guestError('invalid-path', `path not found: ${path}`)
      current = match
    } else {
      if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) {
        throw guestError('invalid-path', `path not found: ${path}`)
      }
      current = current[segment]
    }
  }
  return current
}

function compileRegex(pattern: unknown, flags: unknown) {
  try {
    return new RegExp(guestText(pattern), guestText(flags))
  } catch (error: any) {
    throw guestError('invalid-regex', `invalid regular expression: ${error?.message ?? String(error)}`)
  }
}

function allMatches(text: string, regex: RegExp) {
  const matches: string[] = []
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    matches.push(match[0])
    if (match[0] === '') regex.lastIndex += 1
  }
  return matches
}

export function createGuestRegex() {
  return {
    test: (value: unknown, pattern: unknown, flags?: unknown) => compileRegex(pattern, flags).test(guestText(value)),
    match: (value: unknown, pattern: unknown, flags?: unknown) => {
      const match = compileRegex(pattern, flags).exec(guestText(value))
      return match === null ? '' : match[0]
    },
    matchAll: (value: unknown, pattern: unknown, flags?: unknown) => {
      const rawFlags = guestText(flags)
      const globalFlags = rawFlags.includes('g') ? rawFlags : `${rawFlags}g`
      return allMatches(guestText(value), compileRegex(pattern, globalFlags))
    },
    groups: (value: unknown, pattern: unknown, flags?: unknown) => {
      const match = compileRegex(pattern, flags).exec(guestText(value))
      if (match === null || match.groups === undefined) return undefined
      return { ...match.groups }
    },
    replace: (value: unknown, pattern: unknown, replacement: unknown, flags?: unknown) => guestText(value).replace(compileRegex(pattern, flags), guestText(replacement)),
    split: (value: unknown, pattern: unknown, flags?: unknown) => guestText(value).split(compileRegex(pattern, flags)),
    numbers: (value: unknown) => {
      const numbers: number[] = []
      for (const token of allMatches(guestText(value), new RegExp(NUMBER_SOURCE, 'g'))) {
        const number = Number(token.replace(/,/g, ''))
        if (Number.isFinite(number)) numbers.push(number)
      }
      return numbers
    },
    escape: (value: unknown) => guestText(value).replace(new RegExp(ESCAPE_SOURCE, 'g'), ESCAPE_REPLACEMENT),
  }
}
