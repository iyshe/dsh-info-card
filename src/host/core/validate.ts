/** Save-time validation for platform descriptors, metadata definitions and layout. */
import { isReservedId } from '../catalog.ts'
import { parsePath, isRecord } from './path.ts'
import { parseExpression, checkExpression, analyzeParamTypes, isAssignable, isRecordType, typeLabel } from './expression.ts'
import { functionSpec, isKnownFunction, isKnownSigner } from './functions.ts'

export const ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'composer-dock']
export const FLOATING_ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const EDGE_SIDES = ['left', 'right', 'top', 'bottom']
export const SLOT_ZONES = ['shell.bottom', 'conversation.input.dock', 'conversation.composer.dock', 'sidebar.footer.action']
export const SLOT_FALLBACKS = ['hide', 'float', 'bottom']
export const KINDS = ['currency', 'percent', 'tokens', 'credits', 'count', 'boolean', 'text', 'link']
export const DISPLAY_TYPES = ['text', 'bar', 'badge', 'switch', 'link']
export const DISPLAY_BY_KIND = {
  currency: ['text', 'badge', 'link'],
  percent: ['text', 'bar', 'badge'],
  tokens: ['text', 'badge', 'link'],
  credits: ['text', 'badge', 'link'],
  count: ['text', 'badge', 'link'],
  boolean: ['badge', 'switch'],
  text: ['text', 'badge'],
  link: ['link'],
}
export const DERIVES_BY_KIND = {
  currency: ['value', 'remaining', 'sum'],
  tokens: ['value', 'remaining', 'sum'],
  credits: ['value', 'remaining', 'sum'],
  count: ['value', 'remaining', 'sum'],
  percent: ['ratio', 'remainingPercent'],
  boolean: ['value'],
  text: ['value'],
  link: ['value'],
}
export const PARAM_TYPES = ['text', 'boolean', 'select', 'secret', 'env', 'expression']
export const MAX_PATHS = 6
export const MAX_PATH_LENGTH = 256
export const MAX_CARDS = 24
export const MAX_METRICS_PER_CARD = 4
export const MAX_ROWS_PER_CARD = 4
export const MAX_CELLS_PER_ROW = 4
export const MAX_CELLS_PER_CARD = 8
export const MAX_PLATFORMS = 16
export const MAX_PARAMS = 24

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const HEADER_PATTERN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
const TOKEN = /\{(param|env):([A-Za-z_][A-Za-z0-9_]*)\}/g

export function fail(code, field, message) {
  return { ok: false, error: { code, field, message } }
}

/** @param {unknown} raw @param {boolean} allowHttp @returns {string|undefined} */
export function urlProblem(raw, allowHttp) {
  if (typeof raw !== 'string' || raw.trim() === '') return 'url is required'
  let url
  try {
    url = new URL(raw)
  } catch {
    return 'url is not valid'
  }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) return 'url must use https'
  if (url.username !== '' || url.password !== '') return 'url must not embed credentials'
  if (url.hash !== '') return 'url must not carry a fragment'
  return undefined
}

function isTokenString(value) {
  if (typeof value !== 'string') return false
  return !value.replace(TOKEN, '').includes('{')
}

function expressionRefs(ast, out) {
  if (ast === null || typeof ast !== 'object') return
  if (ast.type === 'var') out.add(`${ast.platform}:${ast.key}`)
  if (ast.type === 'call') for (const arg of ast.args ?? []) expressionRefs(arg.expr, out)
  if (ast.type === 'member') expressionRefs(ast.target, out)
}

/** Find a parameter cycle reachable from one platform's parameters. */
function findParamCycle(platforms, startPlatformId) {
  const refs = new Map()
  for (const platform of platforms) {
    for (const param of platform?.params ?? []) {
      if (param?.type !== 'expression' || typeof param.expression !== 'string') continue
      const parsed = parseExpression(param.expression)
      if (parsed.ok === false) continue
      const out = new Set()
      expressionRefs(parsed.ast, out)
      refs.set(`${platform.id}:${param.key}`, [...out])
    }
  }
  const visited = new Set()
  const trail = new Set()
  const visit = id => {
    if (trail.has(id)) return id
    if (visited.has(id)) return undefined
    trail.add(id)
    for (const next of refs.get(id) ?? []) {
      if (!refs.has(next)) continue
      const found = visit(next)
      if (found !== undefined) return found
    }
    trail.delete(id)
    visited.add(id)
    return undefined
  }
  for (const key of refs.keys()) {
    if (!key.startsWith(`${startPlatformId}:`)) continue
    const found = visit(key)
    if (found !== undefined) return found.split(':').pop()
  }
  return undefined
}

/**
 * Validate one platform descriptor: a namespace of named parameters.
 * @param {unknown} raw
 * @param {{existing?: Array<{id: string}>, builtin?: string[], allowHttp?: boolean, platforms?: Array<Record<string, any>>}} [options]
 */
export function validatePlatform(raw, { existing = [], builtin = [], platforms = [], allowHttp = false } = {}) {
  if (!isRecord(raw)) return fail('invalid-platform', 'platform', 'platform must be an object')
  const platform = raw
  if (typeof platform.id !== 'string' || !ID_PATTERN.test(platform.id)) {
    return fail('invalid-id', 'id', 'id must be 1-32 lowercase letters, digits or hyphens')
  }
  if (platform.id === 'env') return fail('reserved-id', 'id', 'env is reserved for environment variables')
  if (builtin.includes(platform.id)) return fail('reserved-id', 'id', 'id is reserved by a built-in platform')
  if (existing.some(entry => entry.id === platform.id)) return fail('duplicate-id', 'id', 'platform id already exists')
  if (typeof platform.label !== 'string' || platform.label.trim().length === 0 || platform.label.trim().length > 40) {
    return fail('invalid-label', 'label', 'label must be 1-40 characters')
  }
  for (const key of ['baseUrl', 'auth', 'headers', 'kind', 'adapter', 'interfaces']) {
    if (platform[key] !== undefined) return fail('invalid-platform', key, 'platforms no longer carry connection or interface fields')
  }
  const params = platform.params ?? []
  if (!Array.isArray(params) || params.length > MAX_PARAMS) {
    return fail('invalid-params', 'params', `params must be an array with at most ${MAX_PARAMS} entries`)
  }
  const keys = new Set()
  for (const param of params) {
    if (!isRecord(param)) return fail('invalid-params', 'params', 'each param must be an object')
    if (typeof param.key !== 'string' || !REF_PATTERN.test(param.key) || keys.has(param.key)) {
      return fail('invalid-params', `params.${param.key}`, 'param key is malformed or duplicated')
    }
    keys.add(param.key)
    if (typeof param.label !== 'string' || param.label.trim() === '') {
      return fail('invalid-params', `params.${param.key}.label`, 'param label is required')
    }
    if (!PARAM_TYPES.includes(param.type)) return fail('invalid-params', `params.${param.key}.type`, 'unknown parameter type')
    if (param.type === 'secret') {
      if (typeof param.ref !== 'string' || !REF_PATTERN.test(param.ref)) return fail('invalid-params', `params.${param.key}.ref`, 'secret parameters need a credential reference')
    } else if (param.type === 'env') {
      if (typeof param.env !== 'string' || !REF_PATTERN.test(param.env)) return fail('invalid-params', `params.${param.key}.env`, 'env parameters need a variable name')
    } else if (param.type === 'expression') {
      if (typeof param.expression !== 'string' || param.expression.trim() === '') return fail('invalid-expression', `params.${param.key}.expression`, 'an expression is required')
    } else {
      if (param.type === 'boolean' && param.value !== undefined && typeof param.value !== 'boolean') {
        return fail('invalid-params', `params.${param.key}.value`, 'boolean parameters need a boolean value')
      }
      if ((param.type === 'text' || param.type === 'select') && param.value !== undefined && typeof param.value !== 'string') {
        return fail('invalid-params', `params.${param.key}.value`, 'the value must be a string')
      }
      if (param.type === 'select' && (!Array.isArray(param.options) || param.options.length === 0)) {
        return fail('invalid-params', `params.${param.key}.options`, 'select parameters need options')
      }
      if (param.type === 'select' && param.value !== undefined && !param.options.includes(param.value)) {
        return fail('invalid-params', `params.${param.key}.value`, 'the value must be one of the options')
      }
    }
  }
  const others = (platforms ?? []).filter(entry => entry?.id !== platform.id)
  const all = [...others, platform]
  const analysis = analyzeParamTypes(all, functionSpec)
  for (const param of params) {
    if (param.type !== 'expression') continue
    const error = analysis.errors.get(`${platform.id}:${param.key}`)
    if (error !== undefined) return fail(error.code, `params.${param.key}.expression`, error.message)
  }
  const cycle = findParamCycle(all, platform.id)
  if (cycle !== undefined) return fail('param-cycle', `params.${cycle}`, 'parameter references form a cycle')
  if (existing.length >= MAX_PLATFORMS) return fail('too-many-platforms', 'platforms', 'platform limit reached')
  void allowHttp
  return { ok: true, platform }
}

function recordField(type, name) {
  if (!isRecordType(type)) return undefined
  return (type.fields ?? []).find(field => field.name === name)
}

function formatProblem(kind, type) {
  if (type === 'any') return undefined
  if (isRecordType(type)) {
    const value = recordField(type, 'value')
    if (value === undefined) return 'a record output needs a value field'
    if (kind === 'percent') {
      const limit = recordField(type, 'limit')
      if (limit === undefined) return 'percent needs a record output with a limit field'
      if (!isAssignable(limit.type, 'number')) return 'the limit field must be a number'
      if (!isAssignable(value.type, 'number')) return 'the value field must be a number'
      return undefined
    }
    if (kind === 'boolean') return isAssignable(value.type, 'boolean') ? undefined : 'the value field must be a boolean'
    if (kind === 'text') return ['text', 'number', 'boolean', 'time'].some(expected => isAssignable(value.type, expected)) ? undefined : 'the value field must be a scalar'
    return isAssignable(value.type, 'number') ? undefined : 'the value field must be a number'
  }
  if (kind === 'text') return ['text', 'number', 'boolean', 'time'].includes(type) ? undefined : 'text format needs a scalar value'
  if (kind === 'boolean') return isAssignable(type, 'boolean') ? undefined : 'boolean format needs a boolean value'
  if (kind === 'percent') return 'percent needs a record output with value and limit'
  return isAssignable(type, 'number') ? undefined : `${kind} format needs a number value`
}

/**
 * Validate one metadata definition.
 * @param {unknown} raw
 * @param {{platforms: Array<Record<string, any>>, existing?: Array<{id: string}>, isCreate?: boolean, allowHttp?: boolean}} options
 */
export function validateDef(raw, { platforms, existing = [], isCreate = true, allowHttp = false }) {
  if (!isRecord(raw)) return fail('invalid-def', 'def', 'definition must be an object')
  const def = raw
  if (typeof def.id !== 'string' || !ID_PATTERN.test(def.id)) return fail('invalid-id', 'id', 'id must be 1-32 lowercase letters, digits or hyphens')
  if (isReservedId(def.id)) return fail('reserved-id', 'id', 'ids starting with sys- or dsh- are reserved for built-in metadata')
  if (typeof def.label !== 'string' || def.label.trim().length === 0 || def.label.trim().length > 40) {
    return fail('invalid-label', 'label', 'label must be 1-40 characters')
  }
  if (def.refresh !== undefined) {
    if (!isRecord(def.refresh)) return fail('invalid-refresh', 'refresh', 'refresh must be an object')
    const interval = def.refresh.intervalSec
    if (!Number.isInteger(interval) || interval < 30 || interval > 86_400) {
      return fail('invalid-refresh', 'refresh.intervalSec', 'intervalSec must be an integer within 30..86400')
    }
  }
  const platform = platforms.find(entry => entry.id === def.platform)
  if (platform === undefined) return fail('unknown-platform', 'platform', 'unknown platform')
  if (isCreate && existing.some(entry => entry.id === def.id)) return fail('duplicate-id', 'id', 'id already exists')
  if (def.fields !== undefined) return fail('invalid-fields', 'fields', 'metadata items no longer carry function fields')
  if (def.interface !== undefined) return fail('invalid-interface', 'interface', 'metadata items no longer use readouts')

  const format = def.format
  if (format === null || typeof format !== 'object') return fail('invalid-format', 'format', 'format is required')
  if (!KINDS.includes(format.kind)) return fail('invalid-kind', 'format.kind', 'unknown data semantics')
  if (def.display === null || typeof def.display !== 'object') return fail('invalid-display', 'display', 'display is required')
  if (!DISPLAY_TYPES.includes(def.display.type)) return fail('invalid-display', 'display.type', 'unknown display form')
  const allowed = DISPLAY_BY_KIND[format.kind] ?? []
  if (!allowed.includes(def.display.type)) return fail('incompatible-display', 'display.type', `this data semantics does not support ${def.display.type}`)
  const template = format.template
  if (template !== undefined) {
    if (format.kind !== 'text') return fail('invalid-format', 'format.template', 'only text metadata can carry a template')
    if (typeof template !== 'string' || template.length === 0 || template.length > 64) {
      return fail('invalid-format', 'format.template', 'template must be 1-64 characters')
    }
    if (!template.includes('{value}')) return fail('invalid-format', 'format.template', 'template needs a {value} slot')
    const leftover = template.replace(/\{value\}/g, '').replace(/\{limit\}/g, '')
    if (leftover.includes('{') || leftover.includes('}')) {
      return fail('invalid-format', 'format.template', 'template has an unknown placeholder')
    }
  }

  if (format.kind === 'link') {
    if (def.value !== undefined) return fail('invalid-value', 'value', 'link metadata carries no value definition')
    if (def.link === undefined || typeof def.link.url !== 'string') return fail('invalid-link', 'link.url', 'link metrics need a link.url')
    const problem = urlProblem(def.link.url, allowHttp)
    if (problem !== undefined) return fail('invalid-link', 'link.url', problem)
    return { ok: true, def }
  }

  const value = def.value
  if (!isRecord(value) || typeof value.kind !== 'string') return fail('invalid-value', 'value', 'a value definition is required')
  if (!['expression', 'request'].includes(value.kind)) return fail('invalid-value', 'value.kind', 'unknown value kind')

  if (value.kind === 'expression') {
    if (def.extract !== undefined) return fail('invalid-extract', 'extract', 'expression values need no extraction paths')
    if (def.sign !== undefined) return fail('invalid-sign', 'sign', 'only request values may sign')
    if (typeof value.expression !== 'string' || value.expression.trim() === '') {
      return fail('invalid-expression', 'value.expression', 'an expression is required')
    }
    const parsed = parseExpression(value.expression)
    if (parsed.ok === false) return fail(parsed.error.code, 'value.expression', parsed.error.message)
    const analysis = analyzeParamTypes(platforms, functionSpec)
    const checked = checkExpression(parsed.ast, {
      functionOf: functionSpec,
      platformExists: id => platforms.some(entry => entry.id === id),
      typeOfParam: (platformId, key) => {
        const owner = platforms.find(entry => entry.id === platformId)
        if (owner === undefined) return undefined
        if (!(owner.params ?? []).some(param => param.key === key)) return undefined
        if (analysis.errors.has(`${platformId}:${key}`)) return undefined
        return analysis.types.get(`${platformId}:${key}`)
      },
    })
    if (checked.ok === false) return fail(checked.error.code, 'value.expression', checked.error.message)
    const problem = formatProblem(format.kind, checked.type)
    if (problem !== undefined) return fail('incompatible-value', 'value.expression', problem)
    return { ok: true, def }
  }

  // value.kind === 'request'
  if (def.sign !== undefined) {
    if (!isRecord(def.sign) || !isKnownSigner(def.sign.scheme)) return fail('invalid-sign', 'sign.scheme', 'unknown signing scheme')
    const roles = def.sign.credentials ?? {}
    if (!isRecord(roles)) return fail('invalid-sign', 'sign.credentials', 'credentials must be an object')
    for (const [role, key] of Object.entries(roles)) {
      if (!REF_PATTERN.test(role)) return fail('invalid-sign', `sign.credentials.${role}`, 'the role name is malformed')
      if (typeof key !== 'string' || !(platform.params ?? []).some(param => param.key === key)) {
        return fail('invalid-sign', `sign.credentials.${role}`, 'the role must name a platform parameter')
      }
    }
    if (def.sign.options !== undefined && !isRecord(def.sign.options)) return fail('invalid-sign', 'sign.options', 'options must be an object')
  }
  if (!['GET', 'POST'].includes(value.method)) return fail('invalid-request', 'value.method', 'method must be GET or POST')
  if (value.acceptTextJson !== undefined && typeof value.acceptTextJson !== 'boolean') {
    return fail('invalid-request', 'value.acceptTextJson', 'acceptTextJson must be a boolean')
  }
  if (typeof value.url !== 'string' || value.url.trim() === '' || value.url.length > MAX_PATH_LENGTH * 4) {
    return fail('invalid-request', 'value.url', 'a URL template is required')
  }
  if (!isTokenString(value.url)) return fail('invalid-request', 'value.url', 'the URL contains an unsupported placeholder')
  if (value.url.startsWith('/')) return fail('invalid-request', 'value.url', 'the URL must be absolute')
  if (!value.url.includes('{param:') && !value.url.includes('{env:')) {
    const problem = urlProblem(value.url, allowHttp)
    if (problem !== undefined) return fail('invalid-request', 'value.url', problem)
  }
  if (value.headers !== undefined) {
    if (!isRecord(value.headers) || Object.keys(value.headers).length > 16) return fail('invalid-request', 'value.headers', 'headers must be an object with at most 16 entries')
    for (const [name, entry] of Object.entries(value.headers)) {
      if (!HEADER_PATTERN.test(name)) return fail('invalid-request', `value.headers.${name}`, 'header name is malformed')
      if (typeof entry !== 'string' || entry.length > 512) return fail('invalid-request', `value.headers.${name}`, 'header values must be short strings')
    }
  }
  if (value.query !== undefined) {
    if (!isRecord(value.query) || Object.keys(value.query).length > 16) return fail('invalid-request', 'value.query', 'query must be an object with at most 16 entries')
    for (const [name, entry] of Object.entries(value.query)) {
      if (!HEADER_PATTERN.test(name)) return fail('invalid-request', `value.query.${name}`, 'query name is malformed')
      if (typeof entry !== 'string' || entry.length > 256) return fail('invalid-request', `value.query.${name}`, 'query values must be short strings')
    }
  }
  if (value.body !== undefined && JSON.stringify(value.body).length > 8192) return fail('invalid-request', 'value.body', 'the body is too large')
  if (def.extract === undefined) return fail('invalid-extract', 'extract', 'extract is required for request values')
  if (!isRecord(def.extract)) return fail('invalid-extract', 'extract', 'extract must be an object')
  const derive = def.extract?.derive ?? 'value'
  if (!DERIVES_BY_KIND[format.kind]?.includes(derive)) return fail('incompatible-derive', 'extract.derive', `derive ${derive} does not fit ${format.kind}`)
  const paths = ['value', 'limit', 'currency', 'resetsAt', 'direction'].filter(key => def.extract[key] !== undefined)
  if (paths.length > MAX_PATHS) return fail('invalid-extract', 'extract', 'too many paths')
  if (def.extract.value === undefined) return fail('invalid-extract', 'extract.value', 'value path is required')
  for (const key of paths) {
    if (typeof def.extract[key] !== 'string' || def.extract[key].length > MAX_PATH_LENGTH) {
      return fail('invalid-extract', `extract.${key}`, 'path must be a string within the length limit')
    }
    if (parsePath(def.extract[key]) === null) return fail('invalid-path', `extract.${key}`, 'path is malformed')
  }
  if (derive === 'ratio' || derive === 'remainingPercent') {
    if (def.extract.limit === undefined) return fail('invalid-extract', 'extract.limit', 'a ratio needs a limit path')
  }
  if (format.template !== undefined && format.template.includes('{limit}') && def.extract.limit === undefined) {
    return fail('invalid-extract', 'extract.limit', 'a template with {limit} needs a limit path')
  }
  void typeLabel
  return { ok: true, def }
}

export function validateLayout(raw) {
  if (!isRecord(raw)) return fail('invalid-layout', 'layout', 'layout must be an object')
  if (raw.version !== 1 && raw.version !== 2) return fail('invalid-layout', 'layout.version', 'unsupported layout version')
  if (!isRecord(raw.zones)) return fail('invalid-layout', 'layout.zones', 'zones must be an object')
  for (const [zone, value] of Object.entries(raw.zones)) {
    if (!ZONES.includes(zone)) return fail('invalid-layout', `zones.${zone}`, 'unknown zone')
    if (!isRecord(value)) return fail('invalid-layout', `zones.${zone}`, 'zone must be an object')
    for (const key of ['offsetX', 'offsetY']) {
      if (value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < -200 || value[key] > 400)) {
        return fail('invalid-layout', `zones.${zone}.${key}`, 'offset must be within -200..400')
      }
    }
  }
  if (!Array.isArray(raw.cards)) return fail('invalid-layout', 'layout.cards', 'cards must be an array')
  if (raw.cards.length > MAX_CARDS) return fail('invalid-layout', 'layout.cards', 'too many cards')
  const ids = new Set()
  for (const card of raw.cards) {
    if (!isRecord(card)) return fail('invalid-layout', 'cards', 'card must be an object')
    if (typeof card.id !== 'string' || card.id.length === 0 || card.id.length > 32 || ids.has(card.id)) {
      return fail('invalid-layout', 'cards.id', 'card id is missing or duplicated')
    }
    ids.add(card.id)
    if (!ZONES.includes(card.zone)) return fail('invalid-layout', 'cards.zone', 'unknown zone')
    if (!Array.isArray(card.rows)) {
      if (!Array.isArray(card.metrics) || card.metrics.length < 1 || card.metrics.length > MAX_METRICS_PER_CARD) {
        return fail('invalid-layout', 'cards.metrics', 'a card needs 1-4 metric ids or a rows array')
      }
      if (card.metrics.some(id => typeof id !== 'string' || id.length === 0 || id.length > 64)) {
        return fail('invalid-layout', 'cards.metrics', 'metric ids must be strings')
      }
      if (card.layout !== 'rows' && card.layout !== 'inline') {
        return fail('invalid-layout', 'cards.layout', 'layout must be rows or inline')
      }
    } else {
      if (card.rows.length < 1 || card.rows.length > MAX_ROWS_PER_CARD) return fail('invalid-layout', 'cards.rows', 'a card needs 1-4 rows')
      let total = 0
      for (const row of card.rows) {
        if (!isRecord(row)) return fail('invalid-layout', 'cards.rows', 'each row must be an object')
        if (!Array.isArray(row.cells) || row.cells.length < 1 || row.cells.length > MAX_CELLS_PER_ROW) {
          return fail('invalid-layout', 'cards.rows.cells', 'each row needs 1-4 cells')
        }
        for (const cell of row.cells) {
          if (!isRecord(cell)) return fail('invalid-layout', 'cards.rows.cells', 'each cell must be an object')
          if (typeof cell.metric !== 'string' || cell.metric.length === 0 || cell.metric.length > 64) {
            return fail('invalid-layout', 'cards.rows.cells.metric', 'cells need a metadata id')
          }
          if (cell.contentLayout !== undefined && cell.contentLayout !== 'inline' && cell.contentLayout !== 'stacked') {
            return fail('invalid-layout', 'cards.rows.cells.contentLayout', 'cell content layout must be inline or stacked')
          }
          if (cell.label !== undefined && (typeof cell.label !== 'string' || cell.label.length > 40)) {
            return fail('invalid-layout', 'cards.rows.cells.label', 'cell label must be a string of at most 40 characters')
          }
        }
        total += row.cells.length
      }
      if (total > MAX_CELLS_PER_CARD) return fail('invalid-layout', 'cards.rows', 'a card holds at most 8 cells')
    }
    if (card.label !== null && card.label !== undefined && (typeof card.label !== 'string' || card.label.length > 40)) {
      return fail('invalid-layout', 'cards.label', 'label must be null or at most 40 characters')
    }
    if (card.hidden !== undefined && typeof card.hidden !== 'boolean') return fail('invalid-layout', 'cards.hidden', 'hidden must be a boolean')
    if (card.width !== undefined) {
      if (!isRecord(card.width) || !['auto', 'px', '%'].includes(card.width.unit)) return fail('invalid-layout', 'cards.width', 'width unit must be auto, px or %')
      if (card.width.unit !== 'auto') {
        if (typeof card.width.value !== 'number' || !Number.isFinite(card.width.value)) return fail('invalid-layout', 'cards.width.value', 'width needs a numeric value')
        if (card.width.unit === 'px' && (card.width.value < 24 || card.width.value > 1600)) return fail('invalid-layout', 'cards.width.value', 'pixel width must be within 24..1600')
        if (card.width.unit === '%' && (card.width.value < 5 || card.width.value > 100)) return fail('invalid-layout', 'cards.width.value', 'percentage width must be within 5..100')
      }
    }
    if (card.height !== undefined) {
      if (!isRecord(card.height) || !['auto', 'px'].includes(card.height.unit)) return fail('invalid-layout', 'cards.height', 'height unit must be auto or px')
      if (card.height.unit !== 'auto') {
        if (typeof card.height.value !== 'number' || !Number.isFinite(card.height.value)) return fail('invalid-layout', 'cards.height.value', 'height needs a numeric value')
        if (card.height.value < 40 || card.height.value > 800) return fail('invalid-layout', 'cards.height.value', 'pixel height must be within 40..800')
      }
    }
    if (card.align !== undefined) {
      if (!isRecord(card.align)) return fail('invalid-layout', 'cards.align', 'align must be an object')
      if (card.align.horizontal !== undefined && !['left', 'center', 'right'].includes(card.align.horizontal)) return fail('invalid-layout', 'cards.align.horizontal', 'horizontal alignment must be left, center or right')
      if (card.align.vertical !== undefined && !['top', 'center', 'bottom'].includes(card.align.vertical)) return fail('invalid-layout', 'cards.align.vertical', 'vertical alignment must be top, center or bottom')
    }
    if (card.colors !== undefined) {
      if (!isRecord(card.colors)) return fail('invalid-layout', 'cards.colors', 'colors must be an object')
      for (const key of ['background', 'text']) {
        const value = card.colors[key]
        if (value !== undefined && value !== '' && (typeof value !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(value))) {
          return fail('invalid-layout', `cards.colors.${key}`, 'color must be a hex string or empty')
        }
      }
    }
    if (card.anchor !== undefined) {
      if (!isRecord(card.anchor)) return fail('invalid-layout', 'cards.anchor', 'anchor must be an object')
      if (card.anchor.kind === 'floating') {
        if (!FLOATING_ZONES.includes(card.anchor.zone)) return fail('invalid-layout', 'cards.anchor.zone', 'floating anchor needs a corner zone')
      } else if (card.anchor.kind === 'slot') {
        if (!SLOT_ZONES.includes(card.anchor.slot)) return fail('invalid-layout', 'cards.anchor.slot', 'unknown slot zone')
        if (card.anchor.order !== undefined && (!Number.isInteger(card.anchor.order) || card.anchor.order < 0 || card.anchor.order > 1000)) {
          return fail('invalid-layout', 'cards.anchor.order', 'order must be an integer within 0..1000')
        }
        if (card.anchor.fallback !== undefined && !SLOT_FALLBACKS.includes(card.anchor.fallback)) {
          return fail('invalid-layout', 'cards.anchor.fallback', 'fallback must be hide, float or bottom')
        }
      } else if (card.anchor.kind === 'free') {
        for (const axis of ['x', 'y']) {
          const value = card.anchor[axis]
          if (typeof value !== 'number' || !Number.isFinite(value) || value < -20000 || value > 20000) {
            return fail('invalid-layout', `cards.anchor.${axis}`, 'free position needs finite coordinates')
          }
        }
      } else if (card.anchor.kind === 'edge') {
        if (!EDGE_SIDES.includes(card.anchor.edge)) {
          return fail('invalid-layout', 'cards.anchor.edge', 'edge docking needs left, right, top or bottom')
        }
        const axis = card.anchor.edge === 'left' || card.anchor.edge === 'right' ? 'y' : 'x'
        const value = card.anchor[axis]
        if (typeof value !== 'number' || !Number.isFinite(value) || value < -20000 || value > 20000) {
          return fail('invalid-layout', `cards.anchor.${axis}`, 'edge docking needs a finite free-axis coordinate')
        }
      } else {
        return fail('invalid-layout', 'cards.anchor.kind', 'anchor kind must be floating, slot, free or edge')
      }
    }
  }
  return { ok: true, layout: raw }
}
