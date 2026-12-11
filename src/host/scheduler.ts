/** Per-source scheduling: single-flight, per-metadata interval, backoff, shared results. */
const DEFAULT_BACKOFF = [60_000, 120_000, 240_000, 480_000, 900_000]
const DEFAULT_INTERVAL_MS = 300_000
const MIN_INTERVAL_MS = 30_000
const MAX_INTERVAL_MS = 86_400_000

function intervalMsOf(def) {
  const seconds = def?.refresh?.intervalSec
  if (!Number.isInteger(seconds)) return DEFAULT_INTERVAL_MS
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, seconds * 1000))
}

/** A source is due at the fastest interval any of its metadata items asks for. */
function minIntervalOf(defs) {
  let interval = DEFAULT_INTERVAL_MS
  for (const def of defs) interval = Math.min(interval, intervalMsOf(def))
  return interval
}

function blankLoading(def) {
  return {
    id: def.id,
    label: def.label,
    preset: def.preset,
    kind: def.format?.kind ?? 'text',
    display: def.display ?? { type: 'text' },
    format: def.format ?? {},
    status: 'loading',
    text: '—',
    fetchedAt: null,
  }
}

export class Scheduler {
  now: () => number
  backoffMs: number[]
  entries: Map<string, any>

  /** @param {{now?: () => number, backoffMs?: number[]}} [options] */
  constructor(options: { now?: () => number, backoffMs?: number[] } = {}) {
    this.now = options.now ?? (() => Date.now())
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF
    this.entries = new Map()
  }

  entryFor(key, presetId) {
    let entry = this.entries.get(key)
    if (entry === undefined) {
      entry = { key, presetId, defs: [], metrics: new Map(), lastAt: 0, lastAttemptAt: 0, failures: 0, inFlight: null, error: null }
      this.entries.set(key, entry)
    }
    return entry
  }

  /** Group definitions the way a fetch does: one entry per platform + interface + parameters. */
  groups(defs, presetsById) {
    const groups = new Map()
    for (const def of defs) {
      const preset = presetsById.get(def.preset)
      if (preset === undefined) continue
      const key = `${def.preset}|${preset.sourceKey(def)}`
      if (!groups.has(key)) groups.set(key, { key, preset, defs: [] })
      groups.get(key).defs.push(def)
    }
    return groups
  }

  /**
   * @param {Array<Record<string, any>>} defs - definitions in display order.
   * @param {Map<string, Record<string, any>>} presetsById
   * @returns {{metrics: object[], sources: object[]}}
   */
  snapshot(defs, presetsById) {
    const metrics = []
    const groups = new Map()
    for (const def of defs) {
      const preset = presetsById.get(def.preset)
      if (preset === undefined) {
        metrics.push({ ...blankLoading(def), status: 'error', error: { code: 'unknown-preset', message: 'unknown preset' } })
        continue
      }
      const key = `${def.preset}|${preset.sourceKey(def)}`
      const entry = this.entryFor(key, def.preset)
      if (!entry.defs.includes(def)) entry.defs.push(def)
      if (!groups.has(key)) groups.set(key, entry)
      const cached = entry.metrics.get(def.id)
      metrics.push(cached ?? blankLoading(def))
    }
    const sources = [...groups.values()].map(entry => ({
      key: entry.key,
      preset: entry.presetId,
      status: entry.inFlight !== null ? 'loading'
        : entry.error !== null ? (entry.lastAt > 0 ? 'stale' : 'error')
          : entry.lastAt > 0 ? 'ok' : 'idle',
      fetchedAt: entry.lastAt > 0 ? entry.lastAt : null,
      error: entry.error,
    }))
    return { metrics, sources }
  }

  /** Earliest moment any configured source becomes due, or now when nothing was fetched yet. */
  nextDueAt(defs, presetsById) {
    const now = this.now()
    let next = Number.POSITIVE_INFINITY
    let groups = 0
    for (const [key, group] of this.groups(defs, presetsById)) {
      groups += 1
      const entry = this.entries.get(key)
      const reference = entry === undefined ? 0 : (entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt)
      const interval = entry !== undefined && entry.failures > 0
        ? this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
        : minIntervalOf(group.defs)
      next = Math.min(next, (reference > 0 ? reference : now) + interval)
    }
    if (groups === 0) return now + 60_000
    return Number.isFinite(next) ? next : now + 60_000
  }

  /**
   * Refresh every source that is due, then return a snapshot.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} presetsById
   * @param {Record<string, any>} env
   * @param {{force?: boolean, signal?: AbortSignal}} [options]
   */
  async refresh(defs: any[], presetsById: Map<string, any>, env: Record<string, any>, options: { force?: boolean, signal?: AbortSignal } = {}) {
    const force = options.force === true
    const groups = this.groups(defs, presetsById)
    await Promise.all([...groups.entries()].map(async ([key, group]) => {
      const entry = this.entryFor(key, group.preset.id)
      entry.defs = group.defs
      if (entry.inFlight !== null) {
        await entry.inFlight
        return
      }
      const now = this.now()
      const reference = entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt
      if (!force && reference > 0) {
        if (now - reference < minIntervalOf(group.defs)) return
        if (entry.failures > 0) {
          const delay = this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
          if (now - reference < delay) return
        }
      }
      entry.lastAttemptAt = now
      entry.inFlight = (async () => {
        try {
          const result = await group.preset.read(group.defs, env, options.signal)
          for (const [id, metric] of result) entry.metrics.set(id, metric)
          entry.lastAt = this.now()
          entry.failures = 0
          entry.error = null
        } catch (error) {
          entry.failures += 1
          entry.error = { code: error.code ?? 'source-failed', message: error.message ?? 'source failed' }
          for (const def of group.defs) {
            const cached = entry.metrics.get(def.id)
            if (cached === undefined) {
              entry.metrics.set(def.id, {
                ...blankLoading(def),
                status: 'error',
                error: entry.error,
              })
            } else {
              entry.metrics.set(def.id, { ...cached, stale: true, error: entry.error })
            }
          }
        } finally {
          entry.inFlight = null
        }
      })()
      await entry.inFlight
    }))
    return this.snapshot(defs, presetsById)
  }
}