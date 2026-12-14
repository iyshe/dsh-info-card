/** Pure helpers for the expression editor: completion, insertion and type hints. */
import { parseExpression, checkExpression, analyzeParamTypes, typeLabel } from '../../host/core/expression.ts'

const IDENT = '[A-Za-z_][A-Za-z0-9_]*'
const TRAILING_TOKEN = new RegExp(`\\$(?:(${IDENT}))?(?:\\.(${IDENT})?)?$`)

function functionMapOf(functions) {
  return new Map((functions ?? []).map(fn => [fn.id, fn]))
}

function matches(prefix, ...texts) {
  const lower = String(prefix ?? '').toLowerCase()
  if (lower === '') return true
  return texts.some(text => String(text ?? '').toLowerCase().includes(lower))
}

function signatureOf(fn) {
  const inputs = (fn.inputs ?? []).map(input => `${input.name}${input.rest === true ? '...' : ''}: ${input.type}`).join(', ')
  return `$${fn.id}(${inputs}) → ${typeLabel(fn.output)}`
}

/**
 * Completion context at the caret. Returns null when the caret is not inside
 * a `$` token.
 * @param {string} text
 * @param {number} caret
 * @param {{functions?: any[], platforms?: any[]}} model
 */
export function completionAt(text, caret, { functions = [], platforms = [] } = {}) {
  const before = String(text ?? '').slice(0, caret)
  const match = TRAILING_TOKEN.exec(before)
  if (match === null) return null
  const start = caret - match[0].length
  const platformId = match[1]
  const dotted = match[0].includes('.')

  if (!dotted) {
    const prefix = platformId ?? ''
    const items = []
    for (const fn of functions ?? []) {
      if (!matches(prefix, fn.id, fn.label)) continue
      items.push({
        kind: 'function',
        id: fn.id,
        label: fn.label || fn.id,
        detail: signatureOf(fn),
        hasInputs: (fn.inputs ?? []).length > 0,
      })
    }
    for (const platform of platforms ?? []) {
      if (!matches(prefix, platform.id, platform.label)) continue
      items.push({
        kind: 'platform',
        id: platform.id,
        label: platform.label || platform.id,
        detail: `$${platform.id}.`,
      })
    }
    if (matches(prefix, 'env')) {
      items.push({ kind: 'env', label: 'Environment variable', detail: '$env.NAME' })
    }
    return { mode: 'root', start, prefix, items }
  }

  const platform = platformId ?? ''
  const paramPrefix = match[2] ?? ''
  const env = platform === 'env'
  const owner = (platforms ?? []).find(entry => entry.id === platform)
  const items = env
    ? []
    : (owner?.params ?? [])
      .filter(param => matches(paramPrefix, param.key, param.label))
      .map(param => ({
        kind: 'param',
        platform,
        key: param.key,
        label: param.label || param.key,
        detail: `${param.type}${param.type === 'secret' ? ' · secret' : ''}`,
      }))
  return { mode: 'params', start, platform, prefix: paramPrefix, items, env }
}

/**
 * Replace the `$` token at the caret with the selected item.
 * @returns {{value: string, caret: number}}
 */
export function applyCompletion(text, caret, context, item) {
  const source = String(text ?? '')
  const head = source.slice(0, context.start)
  const tail = source.slice(caret)
  let insert
  let offset
  if (item.kind === 'function') {
    const hasInputs = item.hasInputs === true
    insert = hasInputs ? `$${item.id}()` : `$${item.id}()`
    offset = hasInputs ? 1 + item.id.length + 1 : insert.length
  } else if (item.kind === 'platform') {
    insert = `$${item.id}.`
    offset = insert.length
  } else if (item.kind === 'env') {
    insert = '$env.'
    offset = insert.length
  } else if (item.kind === 'param') {
    insert = `$${item.platform}.${item.key}`
    offset = insert.length
  } else {
    return { value: source, caret }
  }
  return { value: head + insert + tail, caret: context.start + offset }
}

function findCallStack(text, caret) {
  const source = String(text ?? '')
  const stack = []
  let quote
  for (let i = 0; i < caret && i < source.length; i++) {
    const ch = source[i]
    if (quote !== undefined) {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === quote) quote = undefined
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') {
      const before = source.slice(0, i)
      const match = new RegExp(`\\$(${IDENT})$`).exec(before)
      stack.push({ fn: match === null ? undefined : match[1], at: i })
      continue
    }
    if (ch === ')') {
      stack.pop()
    }
  }
  const top = stack[stack.length - 1]
  if (top === undefined || top.fn === undefined) return undefined
  // Count top-level commas between the call parenthesis and the caret.
  let depth = 0
  let comma = 0
  quote = undefined
  for (let i = top.at + 1; i < caret; i++) {
    const ch = source[i]
    if (quote !== undefined) {
      if (ch === '\\') i++
      else if (ch === quote) quote = undefined
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ',' && depth === 0) comma++
  }
  return { fn: top.fn, argIndex: comma }
}

/**
 * The function call containing the caret, with the current argument index.
 * @param {string} text
 * @param {number} caret
 * @param {any[]} functions
 */
export function callContextAt(text, caret, functions) {
  const found = findCallStack(text, caret)
  if (found === undefined) return undefined
  const fn = (functions ?? []).find(entry => entry.id === found.fn)
  if (fn === undefined) return { fn: found.fn, argIndex: found.argIndex, spec: undefined }
  return { fn: found.fn, argIndex: found.argIndex, spec: fn }
}

/**
 * Static type of the whole expression, for the editor badge.
 * @param {string} text
 * @param {{functions?: any[], platforms?: any[]}} model
 */
export function expressionType(text, { functions = [], platforms = [] } = {}) {
  const parsed = parseExpression(text)
  if (parsed.ok === false) return { ok: false, error: parsed.error }
  const map = functionMapOf(functions)
  const functionOf = id => map.get(id)
  const analysis = analyzeParamTypes(platforms, functionOf)
  const checked = checkExpression(parsed.ast, {
    functionOf,
    platformExists: id => (platforms ?? []).some(entry => entry.id === id),
    typeOfParam: (platformId, key) => analysis.types.get(`${platformId}:${key}`),
  })
  if (checked.ok === false) return { ok: false, error: checked.error }
  return { ok: true, type: checked.type, label: typeLabel(checked.type) }
}
