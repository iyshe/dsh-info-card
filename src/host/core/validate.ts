/** Save-time structural validation for platform descriptors, definitions and layout. */
import { isReservedId } from '../catalog.ts'
import { DISPLAY_TYPES, isGaugeSize } from './display.ts'
import { isRecord } from './path.ts'
import { SCRIPT_LIMITS } from './script-limits.ts'
import { scriptRuntimeOf } from './script-mode.ts'

export const ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'composer-dock']
export const FLOATING_ZONES = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const EDGE_SIDES = ['left', 'right', 'top', 'bottom']
export const SLOT_ZONES = ['shell.bottom', 'conversation.input.dock', 'conversation.composer.dock', 'sidebar.footer.action']
export const SLOT_FALLBACKS = ['hide', 'float', 'bottom']
export const PARAM_TYPES = ['text', 'boolean', 'select', 'secret', 'env', 'script']
export const MAX_CARDS = 24
export const MAX_METRICS_PER_CARD = 4
export const MAX_ROWS_PER_CARD = 4
export const MAX_CELLS_PER_ROW = 4
export const MAX_CELLS_PER_CARD = 8
export const MAX_PLATFORMS = 16
export const MAX_PARAMS = 24

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function fail(code, field, message) {
  return { ok: false, error: { code, field, message } }
}

/**
 * Validate one platform descriptor: a namespace of named parameters.
 * Script syntax is checked asynchronously by validatePlatformScripts.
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
    if (param.type === 'expression' || param.expression !== undefined) {
      return fail('invalid-params', `params.${param.key}.expression`, 'expression parameters are no longer supported')
    }
    if (!PARAM_TYPES.includes(param.type)) return fail('invalid-params', `params.${param.key}.type`, 'unknown parameter type')
    if (param.type === 'script') {
      if (param.script !== undefined && typeof param.script !== 'string') {
        return fail('invalid-script', `params.${param.key}.script`, 'a script must be text')
      }
      if (typeof param.script !== 'string' || param.script.trim() === '') {
        return fail('invalid-script', `params.${param.key}.script`, 'a script is required')
      }
      if (param.script.length > SCRIPT_LIMITS.maxSourceLength) {
        return fail('invalid-script', `params.${param.key}.script`, `script exceeds ${SCRIPT_LIMITS.maxSourceLength} characters`)
      }
      continue
    }
    if (param.script !== undefined) {
      return fail('invalid-params', `params.${param.key}.script`, 'only script parameters may carry a script')
    }
    if (param.type === 'secret') {
      if (typeof param.ref !== 'string' || !REF_PATTERN.test(param.ref)) return fail('invalid-params', `params.${param.key}.ref`, 'secret parameters need a credential reference')
    } else if (param.type === 'env') {
      if (typeof param.env !== 'string' || !REF_PATTERN.test(param.env)) return fail('invalid-params', `params.${param.key}.env`, 'env parameters need a variable name')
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
  if (existing.length >= MAX_PLATFORMS) return fail('too-many-platforms', 'platforms', 'platform limit reached')
  void platforms
  void allowHttp
  return { ok: true, platform }
}

/**
 * Validate one metadata definition structurally. Script syntax and runtime
 * result types are checked separately.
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
    if (!Number.isInteger(interval) || interval < 5 || interval > 86_400) {
      return fail('invalid-refresh', 'refresh.intervalSec', 'intervalSec must be an integer within 5..86400')
    }
  }
  const platform = platforms.find(entry => entry.id === def.platform)
  if (platform === undefined) return fail('unknown-platform', 'platform', 'unknown platform')
  if (isCreate && existing.some(entry => entry.id === def.id)) return fail('duplicate-id', 'id', 'id already exists')
  for (const key of ['fields', 'interface', 'value', 'format', 'extract', 'sign', 'link']) {
    if (def[key] !== undefined) {
      const code = key === 'value' ? 'invalid-value' : key === 'format' ? 'invalid-format' : key === 'extract' ? 'invalid-extract' : key === 'sign' ? 'invalid-sign' : key === 'link' ? 'invalid-link' : `invalid-${key}`
      return fail(code, key, `${key} is no longer supported; use script`)
    }
  }
  if (def.live !== undefined) return fail('invalid-display', 'live', 'live metadata is built in and read-only')
  if (def.display === null || typeof def.display !== 'object') return fail('invalid-display', 'display', 'display is required')
  if (!DISPLAY_TYPES.includes(def.display.type)) return fail('invalid-display', 'display.type', 'display.type must be text, badge, bar, gauge or switch')
  if (def.display.options !== undefined) return fail('invalid-display', 'display.options', 'display.options is no longer supported')
  if (def.display.type === 'gauge') {
    if (def.display.size !== undefined && !isGaugeSize(def.display.size)) return fail('invalid-display', 'display.size', 'display.size must be mini, small, default or large')
  } else if (def.display.size !== undefined) {
    return fail('invalid-display', 'display.size', 'display.size is only supported for gauge')
  }
  if (typeof def.script !== 'string' || def.script.trim() === '') return fail('invalid-script', 'script', 'a script is required')
  if (def.script.length > SCRIPT_LIMITS.maxSourceLength) return fail('invalid-script', 'script', `script exceeds ${SCRIPT_LIMITS.maxSourceLength} characters`)
  if (def.colorScript !== undefined) {
    if (typeof def.colorScript !== 'string' || def.colorScript.trim() === '') {
      return fail('invalid-script', 'colorScript', 'a color script must be text')
    }
    if (def.colorScript.length > SCRIPT_LIMITS.maxSourceLength) {
      return fail('invalid-script', 'colorScript', `script exceeds ${SCRIPT_LIMITS.maxSourceLength} characters`)
    }
  }
  void allowHttp
  return { ok: true, def }
}

async function compileScript(source, field, kind: 'value' | 'color' | 'param') {
  try {
    if (scriptRuntimeOf(source, kind) === 'node') {
      const { validateNodeScriptSource } = await import('./node-script-runtime.ts')
      await validateNodeScriptSource(source)
    } else {
      const { validateScriptSource } = await import('./script-runtime.ts')
      await validateScriptSource(source)
    }
    return undefined
  } catch (error) {
    return fail(error?.code ?? 'invalid-script', field, error?.message ?? 'invalid script')
  }
}

/** Async script compilation checks for one metadata definition. */
export async function validateScripts(def) {
  if (typeof def?.script === 'string') {
    const problem = await compileScript(def.script, 'script', 'value')
    if (problem !== undefined) return problem
  }
  if (def?.colorScript !== undefined) {
    const problem = await compileScript(def.colorScript, 'colorScript', 'color')
    if (problem !== undefined) return problem
  }
  return { ok: true }
}

/** Async script compilation checks for one platform's script parameters. */
export async function validatePlatformScripts(platform) {
  for (const param of Array.isArray(platform?.params) ? platform.params : []) {
    if (param?.type !== 'script') continue
    const problem = await compileScript(param.script, `params.${param.key}.script`, 'param')
    if (problem !== undefined) return problem
  }
  return { ok: true }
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
    if (card.bare !== undefined && typeof card.bare !== 'boolean') return fail('invalid-layout', 'cards.bare', 'bare must be a boolean')
    if (card.compact !== undefined && typeof card.compact !== 'boolean') return fail('invalid-layout', 'cards.compact', 'compact must be a boolean')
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
