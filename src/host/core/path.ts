/**
 * A bounded path language for metric extraction: `$` followed by `.name`,
 * `['name']` or `[index]` segments. No filters, no functions, no evaluation.
 */

/**
 * Parse one extraction expression.
 * @param {unknown} expr - expression such as `$.data.quota['5h'].used`.
 * @returns {Array<string|number>|null} segments, or null when malformed.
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
 * Read one parsed path.
 * @param {unknown} root - decoded response or synthetic object.
 * @param {Array<string|number>} segments - parsed segments.
 * @returns {{found: boolean, value?: unknown}} lookup result.
 */
export function getPath(root, segments) {
  let current = root
  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current) || segment >= current.length) return { found: false }
      current = current[segment]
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