/** Per-source scheduling: single-flight, per-metadata interval, backoff, shared request results. */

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
    platform: def.platform,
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
  /** Last metric per metadata id, independent of the source key it came from. */
  latest: Map<string, any>

  /** @param {{now?: () => number, backoffMs?: number[]}} [options] */
  constructor(options: { now?: () => number, backoffMs?: number[] } = {}) {
    this.now = options.now ?? (() => Date.now())
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF
    this.entries = new Map()
    this.latest = new Map()
  }

  entryFor(key, platformId) {
    let entry = this.entries.get(key)
    if (entry === undefined) {
      entry = { key, platformId, defs: [], metrics: new Map(), lastAt: 0, lastAttemptAt: 0, failures: 0, inFlight: null, error: null }
      this.entries.set(key, entry)
    }
    return entry
  }

  /** Group definitions by platform and the platform's fetch-group key. */
  groups(defs, runtimesById) {
    const groups = new Map()
    for (const def of defs) {
      const runtime = runtimesById.get(def.platform)
      if (runtime === undefined) continue
      let key
      try {
        key = `${def.platform}|${runtime.sourceKey(def)}`
      } catch {
        key = `${def.platform}|invalid`
      }
      if (!groups.has(key)) groups.set(key, { key, runtime, defs: [] })
      groups.get(key).defs.push(def)
    }
    return groups
  }

  /** Last metric for an id, when one was ever fetched. */
  cachedMetric(id) {
    return this.latest.get(id)
  }

  /**
   * @param {Array<Record<string, any>>} defs - definitions in display order.
   * @param {Map<string, Record<string, any>>} runtimesById
   * @returns {{metrics: object[], sources: object[]}}
   */
  snapshot(defs, runtimesById) {
    const metrics = []
    for (const def of defs) {
      const runtime = runtimesById.get(def.platform)
      if (runtime === undefined) {
        metrics.push({ ...blankLoading(def), status: 'error', error: { code: 'unknown-platform', message: 'unknown platform' } })
        continue
      }
      metrics.push(this.latest.get(def.id) ?? blankLoading(def))
    }
    const groups = this.groups(defs, runtimesById)
    const sources = [...groups.values()].map(group => {
      const entry = this.entryFor(group.key, group.runtime.id)
      entry.defs = group.defs
      return {
        key: entry.key,
        platform: entry.platformId,
        status: entry.inFlight !== null ? 'loading'
          : entry.error !== null ? (entry.lastAt > 0 ? 'stale' : 'error')
            : entry.lastAt > 0 ? 'ok' : 'idle',
        fetchedAt: entry.lastAt > 0 ? entry.lastAt : null,
        error: entry.error,
      }
    })
    return { metrics, sources }
  }

  /**
   * Earliest moment any configured source becomes due.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} runtimesById
   */
  nextDueAt(defs, runtimesById) {
    const now = this.now()
    const groups = this.groups(defs, runtimesById)
    let next = Number.POSITIVE_INFINITY
    let measured = false
    for (const group of groups.values()) {
      const entry = this.entries.get(group.key)
      const reference = entry === undefined ? 0 : (entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt)
      const interval = entry !== undefined && entry.failures > 0
        ? this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
        : minIntervalOf(group.defs)
      next = Math.min(next, (reference > 0 ? reference : now) + interval)
      measured = true
    }
    if (!measured) return now + 60_000
    return Number.isFinite(next) ? next : now + 60_000
  }

  /**
   * Refresh every source that is due, then return a snapshot.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} runtimesById
   * @param {Record<string, any>} env
   * @param {{force?: boolean, signal?: AbortSignal, only?: Set<string>}} [options]
   */
  async refresh(defs, runtimesById, env, options: any = {}) {
    const force = options.force === true
    const only = options.only !== undefined && options.only.size > 0 ? options.only : undefined
    const fetchDefs = only === undefined ? defs : defs.filter(def => only.has(def.id))
    if (fetchDefs.length === 0) return this.snapshot(defs, runtimesById)

    const groups = this.groups(fetchDefs, runtimesById)
    await Promise.all([...groups.entries()].map(async ([key, group]) => {
      const entry = this.entryFor(key, group.runtime.id)
      entry.defs = group.defs
      if (entry.inFlight !== null) {
        await entry.inFlight
        return
      }
      const now = this.now()
      const reference = entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt
      const missingMember = group.defs.some(def => !entry.metrics.has(def.id))
      if (!force && reference > 0 && !missingMember) {
        if (now - reference < minIntervalOf(group.defs)) return
        if (entry.failures > 0) {
          const delay = this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
          if (now - reference < delay) return
        }
      }
      entry.lastAttemptAt = now
      entry.inFlight = (async () => {
        try {
          const result = await group.runtime.read(group.defs, env, options.signal)
          for (const [id, metric] of result) {
            entry.metrics.set(id, metric)
            this.latest.set(id, metric)
          }
          entry.lastAt = this.now()
          entry.failures = 0
          entry.error = null
        } catch (error) {
          entry.failures += 1
          entry.error = { code: error.code ?? 'source-failed', message: error.message ?? 'source failed' }
          for (const def of group.defs) {
            const cached = entry.metrics.get(def.id) ?? this.latest.get(def.id)
            const nextMetric = cached === undefined
              ? { ...blankLoading(def), status: 'error', error: entry.error }
              : { ...cached, stale: true, error: entry.error }
            entry.metrics.set(def.id, nextMetric)
            this.latest.set(def.id, nextMetric)
          }
        } finally {
          entry.inFlight = null
        }
      })()
      await entry.inFlight
    }))

    const known = new Set([...this.groups(defs, runtimesById).keys()])
    for (const key of [...this.entries.keys()]) {
      if (!known.has(key)) this.entries.delete(key)
    }
    return this.snapshot(defs, runtimesById)
  }
}
