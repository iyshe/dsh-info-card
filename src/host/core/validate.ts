/** Save-time validation for metric definitions and panel layout. */
import { isReservedId } from '../catalog.ts'
import { parsePath } from './path.ts'
import { isRecord } from './path.ts'
import { isReference } from './references.ts'

export const ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'composer-dock']
export const FLOATING_ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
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
export const MAX_PATHS = 6
export const MAX_PATH_LENGTH = 256
export const MAX_CARDS = 24
export const MAX_METRICS_PER_CARD = 4
export const MAX_ROWS_PER_CARD = 4
export const MAX_CELLS_PER_ROW = 4
export const MAX_CELLS_PER_CARD = 8
export const MAX_PLATFORMS = 16
export const MAX_PLATFORM_PARAMS = 8
export const MAX_PLATFORM_HEADERS = 16
export const AUTH_TYPES = ['none', 'bearer', 'header', 'query', 'basic']
export const PARAM_TYPES = ['text', 'boolean', 'select']

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const HEADER_PATTERN = /^[A-Za-z0-9-]{1,64}$/
function fail(code, field, message) {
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
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    return 'url must use https'
  }
  if (url.username !== '' || url.password !== '') return 'url must not embed credentials'
  if (url.hash !== '') return 'url must not carry a fragment'
  return undefined
}

function fieldValueProblem(field, value) {
  if (field.type === 'boolean') return typeof value === 'boolean' ? undefined : 'value must be a boolean'
  if (field.type === 'select') {
    const options = Array.isArray(field.options) ? field.options : []
    return options.includes(value) ? undefined : 'value must be one of the declared options'
  }
  if (field.type === 'text') {
    return typeof value === 'string' || isReference(value) ? undefined : 'value must be a string or a reference object'
  }
  return typeof value === 'string' ? undefined : 'value must be a string'
}

function validateOptions(display) {
  const options = display.options ?? {}
  if (options === null || typeof options !== 'object') return fail('invalid-display', 'display.options', 'options must be an object')
  if (options.decimals !== undefined && (!Number.isInteger(options.decimals) || options.decimals < 0 || options.decimals > 4)) {
    return fail('invalid-display', 'display.options.decimals', 'decimals must be 0..4')
  }
  if (options.height !== undefined && (typeof options.height !== 'number' || options.height < 2 || options.height > 12)) {
    return fail('invalid-display', 'display.options.height', 'height must be 2..12')
  }
  if (options.thresholds !== undefined) {
    if (!Array.isArray(options.thresholds) || options.thresholds.length > 4) {
      return fail('invalid-display', 'display.options.thresholds', 'thresholds must hold at most four values')
    }
    let previous = -1
    for (const value of options.thresholds) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100 || value < previous) {
        return fail('invalid-display', 'display.options.thresholds', 'thresholds must be ascending values within 0..100')
      }
      previous = value
    }
  }
  for (const key of ['showLimit', 'showRemaining', 'showReset']) {
    if (options[key] !== undefined && typeof options[key] !== 'boolean') {
      return fail('invalid-display', `display.options.${key}`, `${key} must be a boolean`)
    }
  }
  for (const key of ['onLabel', 'offLabel']) {
    if (options[key] !== undefined && (typeof options[key] !== 'string' || options[key].length > 24)) {
      return fail('invalid-display', `display.options.${key}`, `${key} must be a string of at most 24 characters`)
    }
  }
  return { ok: true }
}

/**
 * Validate one metric definition.
 * @param {unknown} raw - candidate definition.
 * @param {{presets: Array<{id: string, interfaces: Array<{id: string}>}>, existing?: Array<{id: string}>, isCreate?: boolean, allowHttp?: boolean}} options
 */
export function validateDef(raw, { presets, existing = [], isCreate = true, allowHttp = false }) {
  if (!isRecord(raw)) return fail('invalid-def', 'def', 'definition must be an object')
  const def = raw
  if (typeof def.id !== 'string' || !ID_PATTERN.test(def.id)) {
    return fail('invalid-id', 'id', 'id must be 1-32 lowercase letters, digits or hyphens')
  }
  if (isReservedId(def.id)) {
    return fail('reserved-id', 'id', 'ids starting with sys- or dsh- are reserved for built-in metadata')
  }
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
  const preset = presets.find(entry => entry.id === def.preset)
  if (preset === undefined) return fail('unknown-preset', 'preset', 'unknown preset')
  if (isCreate && existing.some(entry => entry.id === def.id)) {
    return fail('duplicate-id', 'id', 'id already exists')
  }
  // A platform with code-declared readouts is driven by an interface; a user
  // HTTP platform is driven by the item's own request. Adapter-backed user
  // platforms sit on the interface side too.
  const hasInterfaces = (preset.interfaces ?? []).length > 0
  const adapterPlatform = preset.kind === 'adapter'
  let shaped = false
  if (hasInterfaces) {
    if (adapterPlatform && def.request !== undefined) {
      return fail('invalid-request', 'request', 'an adapter readout item carries no request')
    }
    const iface = preset.interfaces.find(entry => entry.id === def.interface)
    if (iface === undefined) return fail('unknown-interface', 'interface', 'unknown readout for this platform')
    shaped = iface.shaped === true
    if (def.fields !== undefined && !isRecord(def.fields)) return fail('invalid-fields', 'fields', 'fields must be an object')
    const declared = new Map((iface.fields ?? []).map(field => [field.id, field]))
    for (const [key, value] of Object.entries(def.fields ?? {})) {
      const field = declared.get(key)
      if (field === undefined) return fail('unknown-field', `fields.${key}`, 'field is not declared by this readout')
      const problem = fieldValueProblem(field, value)
      if (problem !== undefined) return fail('invalid-field', `fields.${key}`, problem)
    }
  } else {
    // A link item carries no request: it only opens a page.
    if (def.interface !== undefined) return fail('invalid-interface', 'interface', 'a metadata item defines its own request, not an interface')
    if (def.format?.kind === 'link') {
      if (def.request !== undefined) return fail('invalid-request', 'request', 'a link item carries no request')
    } else {
      const request = def.request
      if (!isRecord(request)) return fail('invalid-request', 'request', 'a request definition is required')
      if (!['GET', 'POST'].includes(request.method)) return fail('invalid-request', 'request.method', 'method must be GET or POST')
      if (typeof request.path !== 'string' || !request.path.startsWith('/') || request.path.length > MAX_PATH_LENGTH || /\s/.test(request.path)) {
        return fail('invalid-request', 'request.path', 'path must start with /, contain no spaces and stay within the length limit')
      }
      if (request.query !== undefined) {
        if (!isRecord(request.query) || Object.keys(request.query).length > 16) {
          return fail('invalid-request', 'request.query', 'query must be an object with at most 16 entries')
        }
        for (const [name, value] of Object.entries(request.query)) {
          if (!HEADER_PATTERN.test(name)) return fail('invalid-request', `request.query.${name}`, 'query parameter name is malformed')
          if (typeof value !== 'string' || value.length > 256) return fail('invalid-request', `request.query.${name}`, 'query values must be short strings')
        }
      }
      if (request.body !== undefined && JSON.stringify(request.body).length > 8192) {
        return fail('invalid-request', 'request.body', 'request body is too large')
      }
    }
    if (def.fields !== undefined && Object.keys(def.fields).length > 0) {
      return fail('invalid-fields', 'fields', 'a metadata item uses its request definition; it declares no fields')
    }
  }
  if (def.format === null || typeof def.format !== 'object') return fail('invalid-format', 'format', 'format is required')
  if (!KINDS.includes(def.format.kind)) return fail('invalid-kind', 'format.kind', 'unknown data semantics')
  if (def.display === null || typeof def.display !== 'object') return fail('invalid-display', 'display', 'display is required')
  if (!DISPLAY_TYPES.includes(def.display.type)) {
    return fail('invalid-display', 'display.type', 'unknown display form')
  }
  const allowed = DISPLAY_BY_KIND[def.format.kind] ?? []
  if (!allowed.includes(def.display.type)) {
    return fail('incompatible-display', 'display.type', `this data semantics does not support ${def.display.type}`)
  }
  const optionsCheck = validateOptions(def.display)
  if (!optionsCheck.ok) return optionsCheck

  const derive = def.extract?.derive ?? 'value'
  // A shaped readout produces its own value, so the extraction derivation does
  // not apply; its format still drives the display.
  if (!shaped && !DERIVES_BY_KIND[def.format.kind].includes(derive)) {
    return fail('incompatible-derive', 'extract.derive', `derive ${derive} does not fit ${def.format.kind}`)
  }

  if (def.format.kind === 'link') {
    if (def.link === undefined || typeof def.link.url !== 'string') {
      return fail('invalid-link', 'link.url', 'link metrics need a link.url')
    }
    const problem = urlProblem(def.link.url, allowHttp)
    if (problem !== undefined) return fail('invalid-link', 'link.url', problem)
    return { ok: true, def }
  }

  if (def.extract === undefined) {
    if (shaped) return { ok: true, def }
    return fail('invalid-extract', 'extract', 'extract is required')
  }
  if (def.extract === null || typeof def.extract !== 'object') {
    return fail('invalid-extract', 'extract', 'extract is required')
  }
  const fields = ['value', 'limit', 'currency', 'resetsAt', 'direction'].filter(key => def.extract[key] !== undefined)
  if (fields.length > MAX_PATHS) return fail('invalid-extract', 'extract', 'too many paths')
  if (def.extract.value === undefined && !shaped) return fail('invalid-extract', 'extract.value', 'value path is required')
  for (const key of fields) {
    if (typeof def.extract[key] !== 'string' || def.extract[key].length > MAX_PATH_LENGTH) {
      return fail('invalid-extract', `extract.${key}`, 'path must be a string within the length limit')
    }
    if (parsePath(def.extract[key]) === null) {
      return fail('invalid-path', `extract.${key}`, 'path is malformed')
    }
  }
  if (derive === 'ratio' || derive === 'remainingPercent') {
    if (def.extract.limit === undefined) return fail('invalid-extract', 'extract.limit', 'a ratio needs a limit path')
  }

  return { ok: true, def }
}

/** @param {unknown} raw @returns {{ok: true, layout?: unknown}|{ok: false, error: object}} */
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
      if (card.rows.length < 1 || card.rows.length > MAX_ROWS_PER_CARD) {
        return fail('invalid-layout', 'cards.rows', 'a card needs 1-4 rows')
      }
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
        }
        total += row.cells.length
      }
      if (total > MAX_CELLS_PER_CARD) return fail('invalid-layout', 'cards.rows', 'a card holds at most 8 cells')
    }
    if (card.label !== null && card.label !== undefined && (typeof card.label !== 'string' || card.label.length > 40)) {
      return fail('invalid-layout', 'cards.label', 'label must be null or at most 40 characters')
    }
    if (card.hidden !== undefined && typeof card.hidden !== 'boolean') {
      return fail('invalid-layout', 'cards.hidden', 'hidden must be a boolean')
    }
    if (card.width !== undefined) {
      if (!isRecord(card.width) || !['auto', 'px', '%'].includes(card.width.unit)) {
        return fail('invalid-layout', 'cards.width', 'width unit must be auto, px or %')
      }
      if (card.width.unit !== 'auto') {
        if (typeof card.width.value !== 'number' || !Number.isFinite(card.width.value)) {
          return fail('invalid-layout', 'cards.width.value', 'width needs a numeric value')
        }
        if (card.width.unit === 'px' && (card.width.value < 24 || card.width.value > 1600)) {
          return fail('invalid-layout', 'cards.width.value', 'pixel width must be within 24..1600')
        }
        if (card.width.unit === '%' && (card.width.value < 5 || card.width.value > 100)) {
          return fail('invalid-layout', 'cards.width.value', 'percentage width must be within 5..100')
        }
      }
    }
    if (card.height !== undefined) {
      if (!isRecord(card.height) || !['auto', 'px'].includes(card.height.unit)) {
        return fail('invalid-layout', 'cards.height', 'height unit must be auto or px')
      }
      if (card.height.unit !== 'auto') {
        if (typeof card.height.value !== 'number' || !Number.isFinite(card.height.value)) {
          return fail('invalid-layout', 'cards.height.value', 'height needs a numeric value')
        }
        if (card.height.value < 40 || card.height.value > 800) {
          return fail('invalid-layout', 'cards.height.value', 'pixel height must be within 40..800')
        }
      }
    }
    if (card.align !== undefined) {
      if (!isRecord(card.align)) return fail('invalid-layout', 'cards.align', 'align must be an object')
      if (card.align.horizontal !== undefined && !['left', 'center', 'right'].includes(card.align.horizontal)) {
        return fail('invalid-layout', 'cards.align.horizontal', 'horizontal alignment must be left, center or right')
      }
      if (card.align.vertical !== undefined && !['top', 'center', 'bottom'].includes(card.align.vertical)) {
        return fail('invalid-layout', 'cards.align.vertical', 'vertical alignment must be top, center or bottom')
      }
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
        if (!FLOATING_ZONES.includes(card.anchor.zone)) {
          return fail('invalid-layout', 'cards.anchor.zone', 'floating anchor needs a corner zone')
        }
      } else if (card.anchor.kind === 'slot') {
        if (!SLOT_ZONES.includes(card.anchor.slot)) {
          return fail('invalid-layout', 'cards.anchor.slot', 'unknown slot zone')
        }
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
      } else {
        return fail('invalid-layout', 'cards.anchor.kind', 'anchor kind must be floating, slot or free')
      }
    }
  }
  return { ok: true, layout: raw }
}

/**
 * Validate one user platform descriptor: an HTTP platform owns its connection
 * and params; an adapter platform owns only the fields its platform type
 * declares, with a fixed base URL and a stored secret reference.
 * @param {unknown} raw
 * @param {{existing?: Array<{id: string}>, builtin?: string[], allowHttp?: boolean, platformTypes?: Array<Record<string, any>>}} [options]
 */
export function validatePlatform(raw, { existing = [], builtin = [], allowHttp = false, platformTypes = [] } = {}) {
  if (!isRecord(raw)) return fail('invalid-platform', 'platform', 'platform must be an object')
  const platform = raw
  if (typeof platform.id !== 'string' || !ID_PATTERN.test(platform.id)) {
    return fail('invalid-id', 'id', 'id must be 1-32 lowercase letters, digits or hyphens')
  }
  if (builtin.includes(platform.id)) return fail('reserved-id', 'id', 'id is reserved by a built-in platform')
  if (existing.some(entry => entry.id === platform.id)) return fail('duplicate-id', 'id', 'platform id already exists')
  if (typeof platform.label !== 'string' || platform.label.trim().length === 0 || platform.label.trim().length > 40) {
    return fail('invalid-label', 'label', 'label must be 1-40 characters')
  }
  if (platform.kind !== undefined && platform.kind !== 'http' && platform.kind !== 'adapter') {
    return fail('invalid-kind', 'kind', 'platform kind must be http or adapter')
  }
  const kind = platform.kind === 'adapter' ? 'adapter' : 'http'

  const params = platform.params ?? []
  if (!Array.isArray(params) || params.length > MAX_PLATFORM_PARAMS) {
    return fail('invalid-params', 'params', `params must be an array with at most ${MAX_PLATFORM_PARAMS} entries`)
  }
  const paramKeys = new Set()
  for (const param of params) {
    if (!isRecord(param)) return fail('invalid-params', 'params', 'each param must be an object')
    if (typeof param.key !== 'string' || !REF_PATTERN.test(param.key) || paramKeys.has(param.key)) {
      return fail('invalid-params', `params.${param.key}`, 'param key is malformed or duplicated')
    }
    paramKeys.add(param.key)
    if (typeof param.label !== 'string' || param.label.trim().length === 0 || param.label.trim().length > 40) {
      return fail('invalid-params', `params.${param.key}.label`, 'param label must be 1-40 characters')
    }
    if (!PARAM_TYPES.includes(param.type)) return fail('invalid-params', `params.${param.key}.type`, 'param type must be text, boolean or select')
    if (param.value !== undefined) {
      if (param.type === 'boolean' && typeof param.value !== 'boolean') return fail('invalid-params', `params.${param.key}.value`, 'boolean params need a boolean value')
      if (param.type !== 'boolean' && typeof param.value !== 'string') return fail('invalid-params', `params.${param.key}.value`, 'params need a string value')
      if (param.type === 'select' && (!Array.isArray(param.options) || !param.options.includes(param.value))) {
        return fail('invalid-params', `params.${param.key}.value`, 'value must be one of the declared options')
      }
    }
    if (param.type === 'select' && (!Array.isArray(param.options) || param.options.length === 0 || param.options.some(option => typeof option !== 'string'))) {
      return fail('invalid-params', `params.${param.key}.options`, 'select params need string options')
    }
  }

  if (kind === 'adapter') return validateAdapterPlatform(platform, { existing, allowHttp, platformTypes, params })

  if (platform.adapter !== undefined) return fail('invalid-adapter', 'adapter', 'only adapter platforms name an adapter')
  const urlIssue = urlProblem(platform.baseUrl, allowHttp)
  if (urlIssue !== undefined) return fail('invalid-url', 'baseUrl', urlIssue)

  const auth = platform.auth ?? { type: 'none' }
  if (!isRecord(auth) || !AUTH_TYPES.includes(auth.type)) {
    return fail('invalid-auth', 'auth.type', 'unknown authentication type')
  }
  if (auth.type !== 'none') {
    if (typeof auth.secretRef !== 'string' || !REF_PATTERN.test(auth.secretRef)) {
      return fail('invalid-auth', 'auth.secretRef', 'credential reference is malformed')
    }
    if (['header', 'query'].includes(auth.type) && (typeof auth.name !== 'string' || !HEADER_PATTERN.test(auth.name))) {
      return fail('invalid-auth', 'auth.name', 'header or query parameter name is malformed')
    }
  }

  if (platform.headers !== undefined) {
    if (!isRecord(platform.headers) || Object.keys(platform.headers).length > MAX_PLATFORM_HEADERS) {
      return fail('invalid-headers', 'headers', `headers must be an object with at most ${MAX_PLATFORM_HEADERS} entries`)
    }
    for (const [name, value] of Object.entries(platform.headers)) {
      if (!HEADER_PATTERN.test(name)) return fail('invalid-headers', `headers.${name}`, 'header name is malformed')
      if (typeof value !== 'string' || value.length > 256) return fail('invalid-headers', `headers.${name}`, 'header value must be a short string')
    }
  }

  if (platform.interfaces !== undefined && Array.isArray(platform.interfaces) && platform.interfaces.length > 0) {
    return fail('invalid-platform', 'interfaces', 'platforms no longer carry interfaces: a metadata item defines its request')
  }

  if (existing.length >= MAX_PLATFORMS) return fail('too-many-platforms', 'platforms', 'platform limit reached')
  return { ok: true, platform }
}

/**
 * The adapter branch: fixed base URL, a stored secret, and only the declared
 * connection fields, each present when required and inside its select options.
 * @param {Record<string, any>} platform
 * @param {{existing: Array<{id: string}>, allowHttp: boolean, platformTypes: Array<Record<string, any>>, params: Array<any>}} context
 */
function validateAdapterPlatform(platform, { existing, allowHttp, platformTypes, params }) {
  const type = platformTypes.find(entry => entry.id === platform.adapter || entry.adapter === platform.adapter)
  if (type === undefined) return fail('unknown-adapter', 'adapter', 'the adapter is not registered')
  const connection = type.connection ?? {}
  if (platform.baseUrl !== connection.baseUrl) return fail('fixed-base-url', 'baseUrl', 'the adapter fixes this base URL')
  const urlIssue = urlProblem(platform.baseUrl, allowHttp)
  if (urlIssue !== undefined) return fail('invalid-url', 'baseUrl', urlIssue)
  if (platform.headers !== undefined) return fail('invalid-headers', 'headers', 'an adapter platform declares no headers')

  const auth = platform.auth
  if (!isRecord(auth) || auth.type !== 'secret') {
    return fail('invalid-auth', 'auth.type', 'an adapter platform stores one secret reference')
  }
  if (typeof auth.secretRef !== 'string' || !REF_PATTERN.test(auth.secretRef)) {
    return fail('invalid-auth', 'auth.secretRef', 'credential reference is malformed')
  }
  if (auth.name !== undefined) return fail('invalid-auth', 'auth.name', 'an adapter platform uses no header name')

  const fields: any[] = Array.isArray(connection.fields) ? connection.fields : []
  const declared = new Map<string, any>()
  for (const field of fields) {
    if (field.target !== 'secret') declared.set(field.id, field)
  }
  for (const param of params) {
    if (!declared.has(param.key)) return fail('invalid-params', `params.${param.key}`, 'the adapter declares no such field')
  }
  for (const field of declared.values()) {
    const param = params.find(entry => entry.key === field.id)
    if (field.required === true && (param === undefined || typeof param.value !== 'string' || param.value.trim() === '')) {
      return fail('missing-field', `params.${field.id}`, `${field.id} is required`)
    }
    if (field.type === 'select' && param !== undefined && param.value !== undefined
      && (!Array.isArray(field.options) || !field.options.includes(param.value))) {
      return fail('invalid-field', `params.${field.id}`, 'value must be one of the declared options')
    }
  }
  if (platform.interfaces !== undefined && Array.isArray(platform.interfaces) && platform.interfaces.length > 0) {
    return fail('invalid-platform', 'interfaces', 'platforms do not carry interfaces: the platform type declares them')
  }
  if (existing.length >= MAX_PLATFORMS) return fail('too-many-platforms', 'platforms', 'platform limit reached')
  return { ok: true, platform }
}
