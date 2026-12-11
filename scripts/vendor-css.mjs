/**
 * Scope third-party component CSS for the plugin.
 *
 * Third-party bundles ship a `body`-scoped variable block plus normalize.css
 * rules (`body,html{...}`, `h1{...}`, `[type=checkbox]{...}`). Injecting that
 * verbatim would restyle the whole Harness window, so every rule is classified:
 * `body`/`html`/`:root` selectors are rewritten to the plugin scope class, rules
 * that belong to the component library are kept, and everything else
 * (normalize resets, @font-face, @page) is dropped. No DOM, no dependencies.
 */

export const SCOPE = '.dsh-ip-arco'

/** Remove every CSS comment, keeping the rule text intact. */
function stripComments(css) {
  let output = ''
  let index = 0
  while (index < css.length) {
    if (css.startsWith('/*', index)) {
      const end = css.indexOf('*/', index + 2)
      index = end < 0 ? css.length : end + 2
      continue
    }
    output += css[index]
    index += 1
  }
  return output
}

/** Split a selector list on commas that are not nested in `()` or `[]`. */
export function splitSelectors(text) {
  const parts = []
  let current = ''
  let depth = 0
  let quote = ''
  for (const char of text) {
    if (quote !== '') {
      current += char
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === '(' || char === '[') depth += 1
    else if (char === ')' || char === ']') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts.map(part => part.trim()).filter(part => part !== '')
}

/**
 * Rewrite one selector into the plugin scope.
 * @returns {string|undefined} the scoped selector, or undefined to drop the selector
 */
export function scopeSelector(selector) {
  const trimmed = selector.trim()
  if (trimmed === '') return undefined
  if (/^(html|body|:root)(?![a-z0-9_-])/i.test(trimmed)) {
    return trimmed.replace(/^(html|body|:root)/i, SCOPE)
  }
  if (/arco/i.test(trimmed)) return trimmed
  return undefined
}

function matchingBrace(css, openIndex) {
  let depth = 0
  let quote = ''
  for (let index = openIndex; index < css.length; index += 1) {
    const char = css[index]
    if (quote !== '') {
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function renderRule(prelude, body, rewrite) {
  if (prelude.startsWith('@')) {
    if (/^@(media|supports|layer|container)/i.test(prelude)) {
      const inner = processBlock(body, rewrite).join('')
      return inner.trim() === '' ? '' : `${prelude}{${inner}}`
    }
    if (/^@(-webkit-)?keyframes/i.test(prelude)) return `${prelude}{${body}}`
    return rewrite ? '' : `${prelude}{${body}}`
  }
  if (rewrite === false) return `${prelude}{${body}}`
  const selectors = splitSelectors(prelude).map(scopeSelector).filter(selector => selector !== undefined)
  return selectors.length === 0 ? '' : `${selectors.join(',')}{${body}}`
}

function processBlock(css, rewrite) {
  const output = []
  let cursor = 0
  while (cursor < css.length) {
    let boundary = -1
    let terminator = ''
    for (let index = cursor; index < css.length; index += 1) {
      const char = css[index]
      if (char === '{' || char === ';') {
        boundary = index
        terminator = char
        break
      }
    }
    if (boundary < 0) {
      const rest = css.slice(cursor).trim()
      if (rest !== '') output.push(rest)
      break
    }
    const prelude = css.slice(cursor, boundary).trim()
    if (terminator === ';') {
      cursor = boundary + 1
      if (/^@charset/i.test(prelude) || /^@import/i.test(prelude)) continue
      if (prelude !== '') output.push(`${prelude};`)
      continue
    }
    const close = matchingBrace(css, boundary)
    if (close < 0) {
      output.push(css.slice(cursor).trim())
      break
    }
    output.push(renderRule(prelude, css.slice(boundary + 1, close), rewrite))
    cursor = close + 1
  }
  return output.filter(entry => entry !== '')
}

/** Scope a vendor stylesheet so it can be injected without touching the host UI. */
export function processVendorCss(css) {
  return processBlock(stripComments(css), true).join('')
}

/**
 * List selectors that would still style the whole document, without rewriting them.
 * @returns {string[]} offending selectors, empty when the stylesheet is safe
 */
export function findGlobalSelectors(css) {
  const offenders = []
  for (const node of processBlock(stripComments(css), false)) {
    const open = node.indexOf('{')
    const selectorText = open < 0 ? node : node.slice(0, open)
    if (selectorText.startsWith('@')) continue
    for (const selector of splitSelectors(selectorText)) {
      const trimmed = selector.trim()
      if (trimmed === '') continue
      if (/^(html|body|:root|\*)(?![a-z0-9_-])/i.test(trimmed)) offenders.push(trimmed)
    }
  }
  return offenders
}