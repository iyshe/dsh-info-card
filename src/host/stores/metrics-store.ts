/** Durable metric definitions and runtime settings. */
import { join } from 'node:path'
import { quarantine, readJsonFile, writeJsonFile } from '../core/atomic.ts'
import { isGaugeSize } from '../core/display.ts'

export const DEFAULT_SETTINGS = {
  timeoutMs: 8000,
  maxResponseBytes: 262_144,
  allowHttp: false,
}

/** A store rejection with a stable code and the offending field. */
export class StoreError extends Error {
  code: string
  field: string
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code: string, field: string, message: string) {
    super(message)
    this.code = code
    this.field = field
  }
}

function defaultState() {
  return { version: 7, settings: { ...DEFAULT_SETTINGS }, platforms: [], defs: [], builtinColors: {}, builtinGaugeSizes: {}, secretRefs: [], seeded: false, platformSeeded: false, balanceMigrated: false, appliedPresets: {} }
}

function normalizeAppliedPresets(value: any) {
  const out = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, entry] of Object.entries(value) as Array<[string, any]>) {
    if (id === '' || entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (entry.outcome !== 'seeded' && entry.outcome !== 'existing') continue
    out[id] = Number.isFinite(entry.at) ? { outcome: entry.outcome, at: entry.at } : { outcome: entry.outcome }
  }
  return out
}

function normalizeState(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const settings = { ...DEFAULT_SETTINGS }
  if (raw.settings !== null && typeof raw.settings === 'object' && !Array.isArray(raw.settings)) {
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (raw.settings[key] !== undefined) settings[key] = raw.settings[key]
    }
  }
  const defs = Array.isArray(raw.defs)
    ? raw.defs
      .filter(def => def !== null && typeof def === 'object' && !Array.isArray(def))
      .map(def => def?.display?.type === 'gauge-mini'
        ? { ...def, display: { ...def.display, type: 'gauge', size: 'mini' } }
        : def)
    : []
  const platforms = Array.isArray(raw.platforms) ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry)) : []
  const builtinColors = {}
  if (raw.builtinColors !== null && typeof raw.builtinColors === 'object' && !Array.isArray(raw.builtinColors)) {
    for (const [id, value] of Object.entries(raw.builtinColors)) {
      if (typeof value === 'string' && value.trim() !== '') builtinColors[id] = value
    }
  }
  const builtinGaugeSizes = {}
  if (raw.builtinGaugeSizes !== null && typeof raw.builtinGaugeSizes === 'object' && !Array.isArray(raw.builtinGaugeSizes)) {
    for (const [id, value] of Object.entries(raw.builtinGaugeSizes)) {
      if (isGaugeSize(value)) builtinGaugeSizes[id] = value
    }
  }
  const state = {
    version: Number.isInteger(raw.version) ? raw.version : 1,
    settings,
    platforms,
    defs,
    builtinColors,
    builtinGaugeSizes,
    secretRefs: [],
    seeded: raw.seeded === true,
    platformSeeded: raw.platformSeeded === true,
    balanceMigrated: raw.balanceMigrated === true,
    appliedPresets: normalizeAppliedPresets(raw.appliedPresets),
  }
  state.secretRefs = collectRefs(state)
  return state
}

function collectRefs(state) {
  const refs = new Set()
  for (const platform of state.platforms ?? []) {
    for (const param of Array.isArray(platform?.params) ? platform.params : []) {
      if (param?.type === 'secret' && typeof param.ref === 'string') refs.add(param.ref)
    }
  }
  return [...refs].sort()
}

/**
 * Validate a settings patch and merge it over the current values.
 * @param {unknown} patch - candidate settings.
 * @param {Record<string, unknown>} base - current settings.
 */
export function mergeSettings(patch, base) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new StoreError('invalid-settings', 'settings', 'settings must be an object')
  }
  const next = { ...base }
  const integer = (key, min, max) => {
    if (patch[key] === undefined) return
    if (!Number.isInteger(patch[key]) || patch[key] < min || patch[key] > max) {
      throw new StoreError('invalid-settings', key, `${key} must be an integer within ${min}..${max}`)
    }
    next[key] = patch[key]
  }
  integer('timeoutMs', 1000, 30_000)
  integer('maxResponseBytes', 1024, 1_048_576)
  if (patch.allowHttp !== undefined) {
    if (typeof patch.allowHttp !== 'boolean') throw new StoreError('invalid-settings', 'allowHttp', 'allowHttp must be a boolean')
    next.allowHttp = patch.allowHttp
  }
  return next
}

export class MetricsStore {
  dir: string
  file: string
  state: any
  corruptPath: string | undefined

  /** @param {string} dir - data directory. */
  constructor(dir: string) {
    this.dir = dir
    this.file = join(dir, 'metrics.json')
    this.state = undefined
    this.corruptPath = undefined
  }

  /** @returns {ReturnType<typeof defaultState>} loaded state. */
  load() {
    if (this.state !== undefined) return this.state
    const result = readJsonFile(this.file)
    if (result.missing === true) {
      this.state = defaultState()
      return this.state
    }
    if (result.error !== undefined) {
      this.corruptPath = result.corruptPath
      this.state = defaultState()
      return this.state
    }
    const normalized = normalizeState(result.value)
    if (normalized === undefined) {
      this.corruptPath = quarantine(this.file)
      this.state = defaultState()
      return this.state
    }
    this.state = normalized
    return this.state
  }

  get defs() {
    return this.load().defs
  }

  get platforms() {
    return this.load().platforms
  }

  get settings() {
    return this.load().settings
  }

  get builtinColors() {
    return this.load().builtinColors
  }

  get builtinGaugeSizes() {
    return this.load().builtinGaugeSizes
  }

  get balanceMigrated() {
    return this.load().balanceMigrated === true
  }

  get appliedPresets() {
    return this.load().appliedPresets
  }

  persist() {
    const state = this.load()
    state.secretRefs = collectRefs(state)
    writeJsonFile(this.file, state)
  }

  /** @param {Array<Record<string, any>>} defs */
  seed(defs) {
    const state = this.load()
    if (state.seeded === true || state.defs.length > 0) return false
    state.defs = defs
    state.seeded = true
    this.persist()
    return true
  }

  /** @param {Array<Record<string, any>>} platforms */
  seedPlatforms(platforms) {
    const state = this.load()
    if (state.platformSeeded === true) return false
    for (const platform of platforms) {
      if (!state.platforms.some(entry => entry?.id === platform.id)) state.platforms.push(platform)
    }
    state.platformSeeded = true
    this.persist()
    return true
  }

  /** @param {Record<string, any>} def */
  define(def) {
    const state = this.load()
    state.defs.push(def)
    this.persist()
    return def
  }

  /** @param {string} id @param {Record<string, any>} def */
  update(id, def) {
    const state = this.load()
    const index = state.defs.findIndex(entry => entry.id === id)
    if (index < 0) throw new StoreError('missing-id', 'id', 'definition does not exist')
    state.defs[index] = def
    this.persist()
    return def
  }

  /** @param {string} id */
  remove(id) {
    const state = this.load()
    const next = state.defs.filter(entry => entry.id !== id)
    if (next.length === state.defs.length) throw new StoreError('missing-id', 'id', 'definition does not exist')
    state.defs = next
    this.persist()
    return { removed: id }
  }

  /**
   * Remove every definition whose id is listed. Does not write when nothing
   * matches, so an idempotent startup pass costs no file churn.
   * @param {Iterable<string>} ids
   * @returns {string[]} removed ids.
   */
  pruneDefs(ids) {
    const state = this.load()
    const doomed = new Set(ids)
    const removed = state.defs.filter(entry => doomed.has(entry.id)).map(entry => entry.id)
    if (removed.length === 0) return []
    state.defs = state.defs.filter(entry => !doomed.has(entry.id))
    this.persist()
    return removed
  }

  /**
   * Store or clear the color-function override for one built-in metadata id.
   * The built-in definition itself stays code-supplied; only this override is
   * persisted. Empty text removes the override.
   * @param {string} id
   * @param {unknown} colorScript
   * @returns {string|undefined}
   */
  setBuiltinColor(id, colorScript) {
    const state = this.load()
    const current = state.builtinColors[id]
    if (typeof colorScript === 'string' && colorScript.trim() !== '') {
      const next = colorScript.trim()
      if (current !== next) {
        state.builtinColors[id] = next
        this.persist()
      }
      return next
    }
    if (current !== undefined) {
      delete state.builtinColors[id]
      this.persist()
    }
    return undefined
  }

  /**
   * Store, change or clear the gauge-size override for one built-in metadata
   * id. Undefined removes the override; the built-in default remains small.
   * @param {string} id
   * @param {string|undefined} size
   * @returns {string|undefined}
   */
  setBuiltinGaugeSize(id, size) {
    const state = this.load()
    const current = state.builtinGaugeSizes[id]
    if (size === undefined) {
      if (current !== undefined) {
        delete state.builtinGaugeSizes[id]
        this.persist()
      }
      return undefined
    }
    if (!isGaugeSize(size)) throw new StoreError('invalid-display', 'display.size', 'display.size must be mini, small, default or large')
    if (current !== size) {
      state.builtinGaugeSizes[id] = size
      this.persist()
    }
    return size
  }

  /** Mark the one-time built-in balance metadata migration as done. */
  markBalanceMigrated() {
    const state = this.load()
    if (state.balanceMigrated === true) return false
    state.balanceMigrated = true
    this.persist()
    return true
  }

  /**
   * Rewrite definitions in place, persisting once. The mapper returns the same
   * object to leave a definition untouched; a new object marks it as changed.
   * @param {(def: Record<string, any>) => Record<string, any>} mapper
   * @returns {string[]} ids whose definition changed.
   */
  mapDefs(mapper) {
    const state = this.load()
    const touched = []
    const next = state.defs.map(def => {
      const mapped = mapper(def)
      if (mapped !== def) touched.push(def.id)
      return mapped
    })
    if (touched.length === 0) return []
    state.defs = next
    this.persist()
    return touched
  }

  /** @param {Record<string, any>} platform */
  definePlatform(platform) {
    const state = this.load()
    state.platforms.push(platform)
    this.persist()
    return platform
  }

  /**
   * Add a platform and its template metadata definitions in one state write.
   * Callers validate both before this runs, so validation failures leave no
   * partial platform behind.
   * @param {Record<string, any>} platform @param {Array<Record<string, any>>} defs
   */
  definePlatformWithDefs(platform, defs) {
    const state = this.load()
    state.platforms.push(platform)
    state.defs.push(...defs)
    this.persist()
    return { platform, defs }
  }

  /** @param {string} id @param {Record<string, any>} platform */
  updatePlatform(id, platform) {
    const state = this.load()
    const index = state.platforms.findIndex(entry => entry.id === id)
    if (index < 0) throw new StoreError('missing-id', 'id', 'platform does not exist')
    state.platforms[index] = platform
    this.persist()
    return platform
  }

  /** @param {string} id */
  removePlatform(id) {
    const state = this.load()
    const next = state.platforms.filter(entry => entry.id !== id)
    if (next.length === state.platforms.length) throw new StoreError('missing-id', 'id', 'platform does not exist')
    state.platforms = next
    this.persist()
    return { removed: id }
  }

  /**
   * Record one preset as handled, atomically with the platform and metadata
   * definitions when this install seeded it. An already recorded preset is a
   * no-op and does not write. `seeded` without its complete payload is refused
   * so a ledger entry never points at a half-written install.
   * @param {string} presetId
   * @param {{ outcome: 'seeded'|'existing', at?: number, platform?: Record<string, any>, defs?: Array<Record<string, any>> }} plan
   */
  applyPresetInstall(presetId, plan) {
    const state = this.load()
    if (typeof presetId !== 'string' || presetId === '') {
      throw new StoreError('invalid-preset', 'preset', 'preset id is required')
    }
    if (Object.prototype.hasOwnProperty.call(state.appliedPresets, presetId)) return false
    if (plan === null || typeof plan !== 'object' || (plan.outcome !== 'seeded' && plan.outcome !== 'existing')) {
      throw new StoreError('invalid-preset', 'outcome', 'preset outcome must be seeded or existing')
    }
    let platforms = state.platforms
    let defs = state.defs
    if (plan.outcome === 'seeded') {
      if (plan.platform === null || typeof plan.platform !== 'object' || Array.isArray(plan.platform) || !Array.isArray(plan.defs)) {
        throw new StoreError('invalid-preset', 'preset', 'a seeded preset needs a platform and metadata definitions')
      }
      if (state.platforms.some(entry => entry?.id === plan.platform.id)) {
        throw new StoreError('duplicate-id', 'platform.id', 'platform id already exists')
      }
      const ids = new Set(state.defs.map(entry => entry?.id))
      if (plan.defs.some(def => ids.has(def?.id))) {
        throw new StoreError('duplicate-id', 'defs', 'metadata id already exists')
      }
      platforms = [...state.platforms, plan.platform]
      defs = [...state.defs, ...plan.defs]
    }
    const previous = this.state
    this.state = {
      ...state,
      platforms,
      defs,
      appliedPresets: {
        ...state.appliedPresets,
        [presetId]: {
          outcome: plan.outcome,
          at: Number.isFinite(plan.at) ? plan.at : Date.now(),
        },
      },
    }
    try {
      this.persist()
    } catch (error) {
      this.state = previous
      throw error
    }
    return true
  }

  /** @param {unknown} patch */
  setSettings(patch) {
    const state = this.load()
    state.settings = mergeSettings(patch, state.settings)
    this.persist()
    return state.settings
  }

  toJSON() {
    const state = this.load()
    return { version: state.version, settings: state.settings, platforms: state.platforms, defs: state.defs, builtinColors: state.builtinColors, builtinGaugeSizes: state.builtinGaugeSizes, secretRefs: state.secretRefs, seeded: state.seeded, platformSeeded: state.platformSeeded, balanceMigrated: state.balanceMigrated, appliedPresets: state.appliedPresets }
  }
}
