/** Save-time validation for metric definitions and panel layout. */
import { parsePath } from './path.ts'
import { isRecord } from './path.ts'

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
export const MAX_DEFS = 32
export const MAX_PATHS = 6
export const MAX_PATH_LENGTH = 256
export const MAX_CARDS = 24
export const MAX_METRICS_PER_CARD = 4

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
  if (typeof def.label !== 'string' || def.label.trim().length === 0 || def.label.trim().length > 40) {
    return fail('invalid-label', 'label', 'label must be 1-40 characters')
  }
  const preset = presets.find(entry => entry.id === def.preset)
  if (preset === undefined) return fail('unknown-preset', 'preset', 'unknown preset')
  if (isCreate && existing.some(entry => entry.id === def.id)) {
    return fail('duplicate-id', 'id', 'id already exists')
  }
  if (preset.id !== 'custom') {
    if (typeof def.interface !== 'string' || !preset.interfaces.some(entry => entry.id === def.interface)) {
      return fail('unknown-interface', 'interface', 'unknown interface for this preset')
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
  if (!DERIVES_BY_KIND[def.format.kind].includes(derive)) {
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

  if (def.extract === null || typeof def.extract !== 'object') {
    return fail('invalid-extract', 'extract', 'extract is required')
  }
  const fields = ['value', 'limit', 'currency', 'resetsAt'].filter(key => def.extract[key] !== undefined)
  if (fields.length > MAX_PATHS) return fail('invalid-extract', 'extract', 'too many paths')
  if (def.extract.value === undefined) return fail('invalid-extract', 'extract.value', 'value path is required')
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

  if (preset.id === 'custom') {
    if (def.request === null || typeof def.request !== 'object') {
      return fail('invalid-request', 'request', 'custom metrics need a request')
    }
    const problem = urlProblem(def.request.url, allowHttp)
    if (problem !== undefined) return fail('invalid-request', 'request.url', problem)
    if (def.request.method !== undefined && !['GET', 'POST'].includes(def.request.method)) {
      return fail('invalid-request', 'request.method', 'method must be GET or POST')
    }
    const auth = def.request.auth ?? { type: 'none' }
    if (!['none', 'bearer', 'header', 'basic', 'query'].includes(auth.type)) {
      return fail('invalid-request', 'request.auth.type', 'unknown auth type')
    }
    if (auth.type !== 'none' && (typeof auth.ref !== 'string' || !REF_PATTERN.test(auth.ref))) {
      return fail('invalid-request', 'request.auth.ref', 'credential reference is malformed')
    }
    if (auth.type === 'header' && (typeof auth.name !== 'string' || !HEADER_PATTERN.test(auth.name))) {
      return fail('invalid-request', 'request.auth.name', 'header name is malformed')
    }
    if (auth.type === 'query' && (typeof auth.name !== 'string' || !HEADER_PATTERN.test(auth.name))) {
      return fail('invalid-request', 'request.auth.name', 'query parameter name is malformed')
    }
    if (def.request.body !== undefined && JSON.stringify(def.request.body).length > 8192) {
      return fail('invalid-request', 'request.body', 'request body is too large')
    }
  } else if (def.fields !== undefined && !isRecord(def.fields)) {
    return fail('invalid-fields', 'fields', 'fields must be an object')
  }

  if (isCreate && existing.length >= MAX_DEFS) return fail('too-many-definitions', 'defs', 'definition limit reached')
  return { ok: true, def }
}

/** @param {unknown} raw @returns {{ok: true, layout?: unknown}|{ok: false, error: object}} */
export function validateLayout(raw) {
  if (!isRecord(raw)) return fail('invalid-layout', 'layout', 'layout must be an object')
  if (raw.version !== 1) return fail('invalid-layout', 'layout.version', 'unsupported layout version')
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
    if (!Array.isArray(card.metrics) || card.metrics.length < 1 || card.metrics.length > MAX_METRICS_PER_CARD) {
      return fail('invalid-layout', 'cards.metrics', 'a card needs 1-4 metric ids')
    }
    if (card.metrics.some(id => typeof id !== 'string' || id.length === 0 || id.length > 64)) {
      return fail('invalid-layout', 'cards.metrics', 'metric ids must be strings')
    }
    if (card.layout !== 'rows' && card.layout !== 'inline') {
      return fail('invalid-layout', 'cards.layout', 'layout must be rows or inline')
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