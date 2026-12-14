/** One-time data migration to the platform/rows document version (metrics + layout). */
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonFile, writeJsonFile } from './atomic.ts'
import { cardRows } from './cards.ts'
import { seedPlatforms, seedWeatherDefs, seedWttrPlatform } from '../seeds.ts'

const DEFAULT_ZONES = {
  'top-left': { offsetX: 16, offsetY: 16 },
  'top-right': { offsetX: 16, offsetY: 16 },
  'bottom-left': { offsetX: 16, offsetY: 16 },
  'bottom-right': { offsetX: 16, offsetY: 16 },
  'composer-dock': { offsetX: 16, offsetY: 16 },
}

const INTERFACE_MAP = {
  system: {
    clock: def => ({ kind: 'function', fn: 'now' }),
    'public-ip': () => ({ kind: 'param', param: 'ip' }),
    host: def => ({ kind: 'param', param: hostParamOf(def.fields?.field) }),
    location: () => ({ kind: 'param', param: 'location' }),
  },
  dsh: {
    balance: () => ({ kind: 'function', fn: 'dshBalance' }),
    info: () => ({ kind: 'function', fn: 'hostInfo' }),
    usage: () => ({ kind: 'function', fn: 'dshUsage' }),
  },
  weather: {
    'current-temp': () => ({ kind: 'function', fn: 'weather' }),
    'feels-like': () => ({ kind: 'function', fn: 'weather' }),
    humidity: () => ({ kind: 'function', fn: 'weather' }),
    wind: () => ({ kind: 'function', fn: 'weather' }),
    condition: () => ({ kind: 'function', fn: 'weather' }),
    'today-range': () => ({ kind: 'function', fn: 'weather' }),
    'tomorrow-range': () => ({ kind: 'function', fn: 'weather' }),
  },
  ark: {
    'coding-plan': () => ({ kind: 'function', fn: 'arkUsage' }),
  },
}

function hostParamOf(field) {
  if (field === 'localIp') return 'localIp'
  if (field === 'os' || field === 'platform') return 'os'
  if (field === 'timezone') return 'timezone'
  return 'hostname'
}

/**
 * The former standalone `deepseek` platform now lives on `dsh`: rewrite stored
 * references once so existing metadata keeps working against the merged
 * platform. Idempotent — with no legacy reference it does not write.
 * @param {import('../stores/metrics-store.ts').MetricsStore} store
 * @returns {string[]} rewritten definition ids.
 */
export function mergeDeepseekPlatform(store) {
  return store.mapDefs(def => {
    if (def?.preset !== 'deepseek') return def
    return { ...def, preset: 'dsh' }
  })
}

const TEMPLATE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

/** Replace known placeholders, leave unknown ones in place (runtime reports them). */
function looseText(value, context) {
  if (typeof value !== 'string') return value
  return value.replace(TEMPLATE, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(context, name)) return match
    const found = context[name]
    return found === undefined || found === null ? match : String(found)
  })
}

function looseValue(value, context) {
  if (typeof value === 'string') return looseText(value, context)
  if (Array.isArray(value)) return value.map(entry => looseValue(entry, context))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) out[key] = looseValue(entry, context)
    return out
  }
  return value
}

const PARAM_TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

/** Rewrite legacy `{name}` placeholders into `{param:name}` when they name a platform parameter. */
function convertTemplate(value, keys) {
  if (typeof value !== 'string') return value
  return value.replace(PARAM_TOKEN, (match, name) => (keys.has(name) ? `{param:${name}}` : match))
}

function convertValue(value, keys) {
  if (typeof value === 'string') return convertTemplate(value, keys)
  if (Array.isArray(value)) return value.map(entry => convertValue(entry, keys))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) out[key] = convertValue(entry, keys)
    return out
  }
  return value
}

const DROPPED_PLATFORMS = new Set(['system', 'dsh', 'deepseek', 'wttr'])

function pruneCard(card, customIds) {
  const rows = cardRows(card)
    .map(row => ({ cells: row.cells.filter(cell => !customIds.has(cell.metric)) }))
    .filter(row => row.cells.length > 0)
  if (rows.length === 0) return undefined
  const { metrics, layout, ...rest } = card
  return { ...rest, rows }
}

function fieldsFor(presets, def) {
  const preset = presets.find(entry => entry.id === def.preset)
  const iface = preset?.interfaces?.find(entry => entry.id === def.interface)
  if (iface === undefined) return def.fields
  const declared = new Set((iface.fields ?? []).map(field => field.id))
  if (def.fields === undefined || def.fields === null || typeof def.fields !== 'object') return {}
  return Object.fromEntries(Object.entries(def.fields).filter(([key]) => declared.has(key)))
}

/**
 * Migrate metrics.json to version 2 once. Safe to re-run: the metrics version
 * is the gate and every step is idempotent.
 * @param {string} dir - data directory.
 * @param {{presets?: Array<Record<string, any>>}} [options]
 */
export function migrateDataV2(dir, options: any = {}) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const metricsRead = readJsonFile(metricsFile)
  if (metricsRead.missing === true || metricsRead.value === undefined) return { migrated: false, customCount: 0, removedCards: 0 }
  const raw = metricsRead.value
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { migrated: false, customCount: 0, removedCards: 0 }
  if (Number(raw.version) >= 2) return { migrated: false, customCount: 0, removedCards: 0 }

  const platforms = Array.isArray(raw.platforms) ? raw.platforms : []
  const presets = options.presets ?? platforms
  const allDefs = Array.isArray(raw.defs) ? raw.defs.filter(def => def !== null && typeof def === 'object') : []
  const customDefs = allDefs.filter(def => def.preset === 'custom')
  const keptDefs = allDefs.filter(def => def.preset !== 'custom').map(def => {
    if (presets.length === 0) return def
    const { request, ...rest } = def
    return { ...rest, fields: fieldsFor(presets, def) }
  })
  const customIds = new Set(customDefs.map(def => def.id))

  if (existsSync(metricsFile)) copyFileSync(metricsFile, `${metricsFile.replace(/\.json$/, '.pre-platforms.json')}`)
  if (existsSync(layoutFile)) copyFileSync(layoutFile, `${layoutFile.replace(/\.json$/, '.pre-platforms.json')}`)
  if (customDefs.length > 0) writeJsonFile(join(dir, 'legacy-custom.json'), { version: 1, defs: customDefs })

  const layoutRead = readJsonFile(layoutFile)
  let removedCards = 0
  if (layoutRead.value !== undefined) {
    const layout = layoutRead.value
    const cards = Array.isArray(layout.cards) ? layout.cards : []
    const nextCards = []
    for (const card of cards) {
      if (card === null || typeof card !== 'object') continue
      const next = pruneCard(card, customIds)
      if (next === undefined) {
        removedCards += 1
        continue
      }
      nextCards.push(next)
    }
    writeJsonFile(layoutFile, {
      version: 2,
      revision: Number.isInteger(layout.revision) ? layout.revision : 1,
      zones: layout.zones ?? DEFAULT_ZONES,
      cards: nextCards,
      seeded: layout.seeded === true,
    })
  }

  const settings = { ...(raw.settings ?? {}) }
  delete settings.refreshMinIntervalMs
  writeJsonFile(metricsFile, {
    version: 2,
    settings,
    platforms,
    defs: keptDefs,
    secretRefs: [...new Set(platforms.map(platform => platform?.auth?.secretRef).filter(ref => typeof ref === 'string'))].sort(),
    seeded: raw.seeded === true,
  })
  return { migrated: true, customCount: customDefs.length, removedCards }
}

/**
 * Migrate metrics.json to version 3: the request definition moves from the
 * platform's interface list into each metadata item. Safe to re-run.
 * @param {string} dir - data directory.
 */
export function migrateDataV3(dir) {
  const metricsFile = join(dir, 'metrics.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, requests: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 3) return { migrated: false, requests: 0 }

  const platforms = Array.isArray(raw.platforms) ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object') : []
  const byId = new Map(platforms.map(platform => [platform.id, platform]))
  const defs = Array.isArray(raw.defs) ? raw.defs : []
  let requests = 0

  const nextDefs = defs.map(def => {
    if (def === null || typeof def !== 'object' || Array.isArray(def)) return def
    const platform = byId.get(def.preset)
    if (platform === undefined) return def
    const iface = (Array.isArray((platform as any).interfaces) ? (platform as any).interfaces : []).find(entry => entry?.id === def.interface)
    if (iface === undefined) return def
    const context = {}
    for (const param of Array.isArray((platform as any).params) ? (platform as any).params : []) {
      if (param?.value !== undefined) context[param.key] = param.value
    }
    for (const [key, value] of Object.entries(def.fields ?? {})) context[key] = value
    requests += 1
    const request = {
      method: iface.method ?? 'GET',
      path: looseText(iface.path ?? '/', context),
      ...(iface.query === undefined ? {} : { query: looseValue(iface.query, context) }),
      ...(iface.body === undefined ? {} : { body: looseValue(iface.body, context) }),
    }
    const { interface: _interface, fields: _fields, ...rest } = def
    return { ...rest, request }
  })

  const nextPlatforms = platforms.map(platform => {
    const { interfaces: _interfaces, ...rest } = platform
    return rest
  })

  try {
    copyFileSync(metricsFile, join(dir, 'metrics.pre-v3.json'))
  } catch {
    // A failed backup never blocks the migration.
  }
  writeJsonFile(metricsFile, { ...raw, version: 3, platforms: nextPlatforms, defs: nextDefs })
  return { migrated: true, requests }
}

/**
 * Migrate metrics.json to version 4: platforms become namespaces of parameters;
 * every definition carries a value source (parameter, function or request) and
 * optional signer. Safe to re-run via the version gate.
 * @param {string} dir - data directory.
 */
export function migrateDataV4(dir) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, legacy: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 4) return { migrated: false, legacy: 0 }

  const oldPlatforms = Array.isArray(raw.platforms) ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object') : []
  const oldDefs = Array.isArray(raw.defs) ? raw.defs.filter(entry => entry !== null && typeof entry === 'object') : []
  const byId = new Map(oldPlatforms.map(platform => [platform.id, platform]))
  const lookup = id => byId.get(id === 'deepseek' ? 'dsh' : id)
  const legacy = []

  const platforms = oldPlatforms.filter(platform => !DROPPED_PLATFORMS.has(platform.id)).map(platform => {
    const params = (Array.isArray(platform.params) ? platform.params : [])
      .filter(param => param !== null && typeof param === 'object' && typeof param.key === 'string')
      .map(param => ({
        key: param.key,
        label: typeof param.label === 'string' ? param.label : param.key,
        type: ['text', 'boolean', 'select'].includes(param.type) ? param.type : 'text',
        ...(param.value === undefined ? {} : { value: param.value }),
        ...(Array.isArray(param.options) ? { options: param.options } : {}),
      }))
    const auth = platform.auth
    if (auth !== null && typeof auth === 'object' && auth.type !== 'none' && typeof auth.secretRef === 'string') {
      params.push({ key: 'secret', label: 'Secret', type: 'secret', ref: auth.secretRef })
    }
    return { id: platform.id, label: typeof platform.label === 'string' ? platform.label : platform.id, params }
  })

  const nextDefs = []
  for (const old of oldDefs) {
    const platform = lookup(old.preset)
    if (platform === undefined) {
      // A definition whose platform vanished stays visible but unconfigured.
      nextDefs.push(disabledDef(old))
      continue
    }
    const mapped = mapDef(old, platform, byId)
    if (mapped === undefined) {
      legacy.push(old)
      nextDefs.push(disabledDef(old))
      continue
    }
    nextDefs.push(mapped)
  }

  try {
    copyFileSync(metricsFile, join(dir, 'metrics.pre-v4.json'))
    if (existsSync(layoutFile)) copyFileSync(layoutFile, join(dir, 'layout.pre-v4.json'))
  } catch {
    // A failed backup never blocks the migration.
  }
  if (legacy.length > 0) writeJsonFile(join(dir, 'legacy-v4.json'), { version: 1, defs: legacy })
  // Only the Ark platform belongs to this version; wttr arrives with version 6.
  const seeded = seedPlatforms().filter(platform => platform.id === 'ark')
  for (const platform of seeded) {
    if (!platforms.some(entry => entry.id === platform.id)) platforms.push(platform)
  }
  writeJsonFile(metricsFile, { ...raw, version: 4, platforms, defs: nextDefs, platformSeeded: true })
  return { migrated: true, legacy: legacy.length }
}

const EXPRESSION_FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/

function exprLiteral(value) {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (value === null) return 'null'
  return JSON.stringify(String(value))
}

function convertArgRef(ref, platform, platformId, nextParams, secretKeys) {
  if (ref === null || typeof ref !== 'object') return 'null'
  if (ref.value !== undefined) return exprLiteral(ref.value)
  if (typeof ref.param === 'string') return `$${platformId}.${ref.param}`
  if (typeof ref.env === 'string') return `$env.${ref.env}`
  if (typeof ref.secret === 'string') {
    const existing = secretKeys.get(ref.secret)
    if (existing !== undefined) return `$${platformId}.${existing}`
    let key = `secret_${secretKeys.size + 1}`
    while ((platform.params ?? []).some(param => param.key === key) || nextParams.some(param => param.key === key)) {
      key = `${key}_`
    }
    nextParams.push({ key, label: 'Secret', type: 'secret', ref: ref.secret })
    secretKeys.set(ref.secret, key)
    return `$${platformId}.${key}`
  }
  if (typeof ref.fn === 'string') {
    const args = (Array.isArray(ref.args) ? ref.args : []).map(entry => convertArgRef(entry, platform, platformId, nextParams, secretKeys))
    return `$${ref.fn}(${args.join(', ')})`
  }
  return 'null'
}

function functionExpression(fn, fields) {
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return `$${fn}()`
  const args = []
  for (const [key, value] of Object.entries(fields)) {
    if (!EXPRESSION_FIELD.test(key) || value === undefined) continue
    args.push(`${key}: ${exprLiteral(value)}`)
  }
  return `$${fn}(${args.join(', ')})`
}

function convertPlatformParam(param, platform, platformId, nextParams, secretKeys) {
  if (param.type !== 'function') {
    const copy = { ...param }
    if (copy.type === 'expression') {
      copy.expression = typeof copy.expression === 'string' ? copy.expression : ''
    }
    return copy
  }
  const args = Array.isArray(param.args) ? param.args : []
  const expression = `$${String(param.fn ?? '')}(${args.map(entry => convertArgRef(entry, platform, platformId, nextParams, secretKeys)).join(', ')})`
  const next: any = {
    key: param.key,
    label: param.label,
    type: 'expression',
    expression,
  }
  if (param.help !== undefined) next.help = param.help
  return next
}

function migratePlatformV5(platform) {
  const secretKeys = new Map()
  for (const param of platform.params ?? []) {
    if (param?.type === 'secret' && typeof param.ref === 'string' && !secretKeys.has(param.ref)) secretKeys.set(param.ref, param.key)
  }
  const nextParams = []
  for (const param of platform.params ?? []) {
    if (param === null || typeof param !== 'object') continue
    nextParams.push(convertPlatformParam(param, platform, platform.id, nextParams, secretKeys))
  }
  return { ...platform, params: nextParams }
}

function migrateDefV5(def) {
  if (def.format?.kind === 'link') {
    const next = { ...def }
    delete next.fields
    return next
  }
  const value = def.value
  const next = { ...def }
  delete next.fields
  if (value === null || typeof value !== 'object') {
    if (value === undefined && def.request !== undefined) {
      // Extremely old request shape: leave it to the v4 pass; nothing to do here.
      return next
    }
    return next
  }
  if (value.kind === 'request') return next
  const platformId = def.platform
  if (value.kind === 'param') {
    next.value = { kind: 'expression', expression: `$${platformId}.${value.param}` }
    delete next.extract
  } else if (value.kind === 'env') {
    next.value = { kind: 'expression', expression: `$env.${value.name}` }
    delete next.extract
  } else if (value.kind === 'function') {
    next.value = { kind: 'expression', expression: functionExpression(value.fn, def.fields) }
    delete next.extract
  } else if (value.kind === 'expression') {
    next.value = { kind: 'expression', expression: typeof value.expression === 'string' ? value.expression : '' }
    delete next.extract
  }
  return next
}

const ARK_LEGACY_DEFS = [
  { id: 'ark-session', label: '方舟 5 小时窗口', expression: '$arkUsage(window: "session", measure: "used")' },
  { id: 'ark-weekly', label: '方舟本周窗口', expression: '$arkUsage(window: "weekly", measure: "used")' },
  { id: 'ark-monthly', label: '方舟本月窗口', expression: '$arkUsage(window: "monthly", measure: "used")' },
]

function referencedMetricIds(layoutFile) {
  const read = readJsonFile(layoutFile)
  const ids = new Set()
  const layout = read.value
  if (layout === null || typeof layout !== 'object' || !Array.isArray(layout.cards)) return ids
  for (const card of layout.cards) {
    if (card === null || typeof card !== 'object') continue
    for (const row of cardRows(card)) {
      for (const cell of row.cells ?? []) {
        if (typeof cell?.metric === 'string') ids.add(cell.metric)
      }
    }
  }
  return ids
}

/**
 * Migrate metrics.json to version 5: function values and function parameters
 * become expressions, Ark metadata leaves the built-in catalog, and only
 * referenced Ark ids are materialized as user definitions. Safe to re-run.
 * @param {string} dir - data directory.
 */
export function migrateDataV5(dir) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, legacy: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 5) return { migrated: false, legacy: 0 }

  const platforms = Array.isArray(raw.platforms) ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object') : []
  const defs = Array.isArray(raw.defs) ? raw.defs.filter(entry => entry !== null && typeof entry === 'object') : []
  const nextPlatforms = platforms.map(migratePlatformV5)
  const nextDefs = defs.map(migrateDefV5)

  const referenced = referencedMetricIds(layoutFile)
  if (nextPlatforms.some(platform => platform.id === 'ark')) {
    for (const entry of ARK_LEGACY_DEFS) {
      if (!referenced.has(entry.id)) continue
      if (nextDefs.some(def => def.id === entry.id)) continue
      nextDefs.push({
        id: entry.id,
        label: entry.label,
        platform: 'ark',
        value: { kind: 'expression', expression: entry.expression },
        format: { kind: 'percent' },
        display: { type: 'bar', options: { showReset: true } },
        refresh: { intervalSec: 300 },
      })
    }
  }

  try {
    copyFileSync(metricsFile, join(dir, 'metrics.pre-v5.json'))
    if (existsSync(layoutFile)) copyFileSync(layoutFile, join(dir, 'layout.pre-v5.json'))
  } catch {
    // A failed backup never blocks the migration.
  }
  writeJsonFile(metricsFile, { ...raw, version: 5, platforms: nextPlatforms, defs: nextDefs })
  return { migrated: true, legacy: 0 }
}

/**
 * Migrate metrics.json to version 6: the built-in weather platform retires, the
 * `wttr` user platform and its seven preset items are seeded, and stored
 * definitions that still point at `weather` follow the new platform. Safe to
 * re-run via the version gate; an existing preset id is never overwritten.
 * @param {string} dir - data directory.
 */
export function migrateDataV6(dir) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, seeded: 0, remapped: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 6) return { migrated: false, seeded: 0, remapped: 0 }

  const platforms = Array.isArray(raw.platforms)
    ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
    : []
  const defs = Array.isArray(raw.defs)
    ? raw.defs.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
    : []

  let remapped = 0
  const nextDefs = defs.map(def => {
    if (def.platform !== 'weather') return def
    remapped += 1
    return { ...def, platform: 'wttr' }
  })
  const nextPlatforms = platforms.filter(platform => platform.id !== 'weather')
  const wttr = seedWttrPlatform()
  const existingWttr = nextPlatforms.find(platform => platform.id === 'wttr')
  if (existingWttr === undefined) {
    nextPlatforms.push(wttr)
  } else if (!(existingWttr.params ?? []).some(param => param?.key === 'city')) {
    const index = nextPlatforms.indexOf(existingWttr)
    nextPlatforms[index] = { ...existingWttr, params: [...(existingWttr.params ?? []), wttr.params[0]] }
  }
  let seeded = 0
  for (const def of seedWeatherDefs()) {
    if (nextDefs.some(entry => entry.id === def.id)) continue
    nextDefs.push(def)
    seeded += 1
  }

  try {
    copyFileSync(metricsFile, join(dir, 'metrics.pre-v6.json'))
    if (existsSync(layoutFile)) copyFileSync(layoutFile, join(dir, 'layout.pre-v6.json'))
  } catch {
    // A failed backup never blocks the migration.
  }
  writeJsonFile(metricsFile, { ...raw, version: 6, platforms: nextPlatforms, defs: nextDefs })
  return { migrated: true, seeded, remapped }
}

function disabledDef(old) {
  const { interface: _interface, preset, request, fields, ...rest } = old
  void request
  void fields
  return { ...rest, platform: String(preset ?? ''), value: { kind: 'env', name: 'LEGACY_DISABLED' } }
}

function mapInterface(platform, def) {
  const tableKey = platform.adapter === 'volcengine-ark' ? 'ark' : platform.id
  const table = INTERFACE_MAP[tableKey]
  if (table === undefined) return undefined
  const entry = table[def.interface]
  if (entry === undefined) return undefined
  return entry(def)
}

function mapDef(old, platform, byId) {
  const base = {
    id: old.id,
    label: old.label,
    platform: platform.id,
    format: old.format ?? { kind: 'text' },
    display: old.display ?? { type: 'text' },
    ...(old.refresh === undefined ? {} : { refresh: old.refresh }),
    ...(old.link === undefined ? {} : { link: old.link }),
  }

  if (old.format?.kind === 'link') return { ...base, link: old.link }

  if (old.interface !== undefined) {
    if (platform.id === 'wttr') {
      return {
        ...base,
        platform: 'weather',
        value: { kind: 'function', fn: 'weather' },
        fields: { city: old.fields?.city ?? 'auto', metric: old.interface },
        extract: undefined,
      }
    }
    const value = mapInterface(platform, old)
    if (value === undefined) return undefined
    const fields = { ...(old.fields ?? {}) }
    if (platform.id === 'dsh' && old.interface === 'usage') {
      delete fields.keyId
      if (typeof old.fields?.keyId === 'string') fields.keyId = old.fields.keyId
    }
    return { ...base, value, fields, ...(old.extract === undefined ? {} : { extract: old.extract }) }
  }

  if (old.request !== undefined && old.request !== null && typeof old.request === 'object') {
    return mapRequestDef(old, platform, base, byId)
  }

  return undefined
}

function mapRequestDef(old, platform, base, byId) {
  const baseUrl = typeof platform.baseUrl === 'string' ? platform.baseUrl : ''
  const path = typeof old.request.path === 'string' ? old.request.path : '/'
  const keys = new Set([
    ...(Array.isArray(platform.params) ? platform.params.map(param => param.key) : []),
    'secret',
  ])
  let url
  try {
    url = new URL(path, baseUrl || undefined).href
  } catch {
    url = path
  }
  const headers = { ...convertValue(platform.headers ?? {}, keys), ...convertValue(old.request.headers ?? {}, keys) }
  const query = convertValue({ ...(old.request.query ?? {}) }, keys)
  let sign
  const auth = platform.auth
  if (auth !== null && typeof auth === 'object' && auth.type !== 'none' && typeof auth.secretRef === 'string') {
    if (auth.type === 'bearer') headers.authorization = 'Bearer {param:secret}'
    else if (auth.type === 'header' && typeof auth.name === 'string') headers[auth.name.toLowerCase()] = '{param:secret}'
    else if (auth.type === 'query' && typeof auth.name === 'string') query[auth.name] = '{param:secret}'
    else if (auth.type === 'basic') sign = { scheme: 'basic', credentials: { sk: 'secret' } }
  }
  const value = {
    kind: 'request',
    method: old.request.method === 'POST' ? 'POST' : 'GET',
    url: convertTemplate(String(url), keys),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(Object.keys(query).length > 0 ? { query } : {}),
    ...(old.request.body === undefined ? {} : { body: convertValue(old.request.body, keys) }),
  }
  void byId
  return {
    ...base,
    value,
    ...(sign === undefined ? {} : { sign }),
    extract: old.extract ?? { value: '$' },
  }
}
