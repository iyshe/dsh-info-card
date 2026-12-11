/** Durable metric definitions and runtime settings. */
import { join } from 'node:path'
import { quarantine, readJsonFile, writeJsonFile } from '../core/atomic.ts'

export const DEFAULT_SETTINGS = {
  refreshMinIntervalMs: 180_000,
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
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, defs: [], secretRefs: [], seeded: false }
}

function normalizeState(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const settings = { ...DEFAULT_SETTINGS }
  if (raw.settings !== null && typeof raw.settings === 'object' && !Array.isArray(raw.settings)) {
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (raw.settings[key] !== undefined) settings[key] = raw.settings[key]
    }
  }
  const defs = Array.isArray(raw.defs) ? raw.defs.filter(def => def !== null && typeof def === 'object' && !Array.isArray(def)) : []
  const state = { version: 1, settings, defs, secretRefs: [], seeded: raw.seeded === true }
  state.secretRefs = collectRefs(state)
  return state
}

function collectRefs(state) {
  const refs = new Set()
  for (const def of state.defs) {
    const ref = def?.request?.auth?.ref
    if (typeof ref === 'string') refs.add(ref)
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
  integer('refreshMinIntervalMs', 60_000, 3_600_000)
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

  get settings() {
    return this.load().settings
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

  /** @param {unknown} patch */
  setSettings(patch) {
    const state = this.load()
    state.settings = mergeSettings(patch, state.settings)
    this.persist()
    return state.settings
  }

  toJSON() {
    const state = this.load()
    return { version: 1, settings: state.settings, defs: state.defs, secretRefs: state.secretRefs, seeded: state.seeded }
  }
}