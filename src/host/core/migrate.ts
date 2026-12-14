/** One-time data migration to the platform/rows document version (metrics + layout). */
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonFile, writeJsonFile } from './atomic.ts'
import { cardRows } from './cards.ts'
import { createPresets } from '../presets/index.ts'

const DEFAULT_ZONES = {
  'top-left': { offsetX: 16, offsetY: 16 },
  'top-right': { offsetX: 16, offsetY: 16 },
  'bottom-left': { offsetX: 16, offsetY: 16 },
  'bottom-right': { offsetX: 16, offsetY: 16 },
  'composer-dock': { offsetX: 16, offsetY: 16 },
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
    return {
      ...def,
      preset: 'dsh',
      interface: def.interface === 'account-balance' ? 'balance' : def.interface,
    }
  })
}

function backup(file) {
  if (!existsSync(file)) return
  try {
    copyFileSync(file, `${file.replace(/\.json$/, '.pre-platforms.json')}`)
  } catch {
    // A failed backup never blocks the migration; the plan still keeps the legacy archive.
  }
}

function fieldsFor(presets, def) {
  const preset = presets.find(entry => entry.id === def.preset)
  const iface = preset?.interfaces?.find(entry => entry.id === def.interface)
  if (iface === undefined) return def.fields
  const declared = new Set((iface.fields ?? []).map(field => field.id))
  if (def.fields === undefined || def.fields === null || typeof def.fields !== 'object') return {}
  return Object.fromEntries(Object.entries(def.fields).filter(([key]) => declared.has(key)))
}

function pruneCard(card, customIds) {
  const rows = cardRows(card)
    .map(row => ({ cells: row.cells.filter(cell => !customIds.has(cell.metric)) }))
    .filter(row => row.cells.length > 0)
  if (rows.length === 0) return undefined
  const { metrics, layout, ...rest } = card
  return { ...rest, rows }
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

/**
 * Migrate metrics.json to version 3: the request definition moves from the
 * platform's interface list into each metadata item, rendered with the values
 * that item already carried. Platform descriptors keep only the connection.
 * Safe to re-run: the version gate makes it idempotent.
 * @param {string} dir - data directory.
 * @returns {{migrated: boolean, requests: number}}
 */
export function migrateDataV3(dir: string) {
  const metricsFile = join(dir, 'metrics.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, requests: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 3) return { migrated: false, requests: 0 }

  const platforms: any[] = Array.isArray(raw.platforms) ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object') : []
  const byId = new Map<string, any>(platforms.map(platform => [platform.id, platform]))
  const defs: any[] = Array.isArray(raw.defs) ? raw.defs : []
  let requests = 0

  const nextDefs = defs.map((def: any) => {
    if (def === null || typeof def !== 'object' || Array.isArray(def)) return def
    const platform = byId.get(def.preset)
    if (platform === undefined) return def
    const iface = (Array.isArray(platform.interfaces) ? platform.interfaces : []).find(entry => entry?.id === def.interface)
    if (iface === undefined) return def
    const context = {}
    for (const param of Array.isArray(platform.params) ? platform.params : []) {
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
 * Migrate metrics.json/layout.json to version 2 once. Safe to re-run: the metrics
 * version is the gate and every step is idempotent.
 * @param {string} dir - data directory.
 * @param {{presets?: Array<Record<string, any>>, now?: () => number}} [options]
 */
export function migrateDataV2(dir: string, options: { presets?: Array<Record<string, any>> } = {}) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const metricsRead = readJsonFile(metricsFile)
  if (metricsRead.missing === true || metricsRead.value === undefined) return { migrated: false, customCount: 0, removedCards: 0 }
  const raw = metricsRead.value
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { migrated: false, customCount: 0, removedCards: 0 }
  if (Number(raw.version) >= 2) return { migrated: false, customCount: 0, removedCards: 0 }

  const platforms = Array.isArray(raw.platforms) ? raw.platforms : []
  const presets = options.presets ?? createPresets(platforms)
  const allDefs = Array.isArray(raw.defs) ? raw.defs.filter(def => def !== null && typeof def === 'object') : []
  const customDefs = allDefs.filter(def => def.preset === 'custom')
  const keptDefs = allDefs.filter(def => def.preset !== 'custom').map(def => {
    const { request, ...rest } = def
    return { ...rest, fields: fieldsFor(presets, def) }
  })
  const customIds = new Set(customDefs.map(def => def.id))

  backup(metricsFile)
  backup(layoutFile)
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