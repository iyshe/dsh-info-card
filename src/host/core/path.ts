/**
 * A bounded path language for metric extraction: `$` followed by `.name`,
 * `['name']`, `[index]` or an equality selector `[?field=value]`.
 * No functions, no evaluation beyond the selector.
 */

/**
 * Parse one extraction expression.
 * @param {unknown} expr - e.g. `$.data.quota['5h'].used` or `$.items[?Level=session].Percent`.
 * @returns {Array<string|number|{select: {field: string, value: string}}>|null}
 */
export function parsePath(expr) {
  if (typeof expr !== 'string' || expr.length === 0 || expr[0] !== '$') return null
  const segments = []
  let i = 1
  while (i < expr.length) {
    const ch = expr[i]
    if (ch === '.') {
      const match = /^[A-Za-z0-9_$-]+/.exec(expr.slice(i + 1))
      if (match === null) return null
      segments.push(match[0])
      i += 1 + match[0].length
      continue
    }
    if (ch === '[') {
      if (expr[i + 1] === '?') {
        const close = expr.indexOf(']', i + 2)
        if (close < 0) return null
        const inner = expr.slice(i + 2, close)
        const eq = inner.indexOf('=')
        if (eq <= 0) return null
        const field = inner.slice(0, eq).trim()
        if (!/^[A-Za-z_][A-Za-z0-9_$-]*$/.test(field)) return null
        let value = inner.slice(eq + 1).trim()
        const quoted = /^(['"])(.*)\1$/.exec(value)
        if (quoted !== null) value = quoted[2]
        if (value === '' || /[\[\]]/.test(value)) return null
        segments.push({ select: { field, value } })
        i = close + 1
        continue
      }
      const close = expr.indexOf(']', i + 1)
      if (close < 0) return null
      const inner = expr.slice(i + 1, close)
      if (/^\d+$/.test(inner)) {
        segments.push(Number(inner))
      } else {
        const quoted = /^(['"])(.*)\1$/.exec(inner)
        if (quoted === null) return null
        segments.push(quoted[2])
      }
      i = close + 1
      continue
    }
    return null
  }
  return segments
}

/**
 * Read one parsed path. A selector picks the first matching array member.
 * @param {unknown} root
 * @param {Array<string|number|{select: {field: string, value: string}}>} segments
 * @returns {{found: boolean, value?: unknown}}
 */
export function getPath(root, segments) {
  let current = root
  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current) || segment >= current.length) return { found: false }
      current = current[segment]
      continue
    }
    if (typeof segment === 'object' && segment !== null && segment.select !== undefined) {
      if (!Array.isArray(current)) return { found: false }
      const { field, value } = segment.select
      let match
      for (const entry of current) {
        if (entry === null || typeof entry !== 'object') continue
        if (String(entry[field]) === value) {
          match = entry
          break
        }
      }
      if (match === undefined) return { found: false }
      current = match
      continue
    }
    if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return { found: false }
    }
    current = current[segment]
  }
  return { found: true, value: current }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
