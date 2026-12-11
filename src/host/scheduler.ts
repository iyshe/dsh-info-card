/** Per-source scheduling: single-flight, minimum interval, backoff, shared results. */
const DEFAULT_BACKOFF = [60_000, 120_000, 240_000, 480_000, 900_000]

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
  minIntervalMs: number
  entries: Map<string, any>

  /** @param {{now?: () => number, minIntervalMs?: number, backoffMs?: number[]}} [options] */
  constructor(options: { now?: () => number, minIntervalMs?: number, backoffMs?: number[] } = {}) {
    this.now = options.now ?? (() => Date.now())
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF
    this.minIntervalMs = options.minIntervalMs ?? 180_000
    this.entries = new Map()
  }

  /** @param {number} value - minimum upstream interval in milliseconds. */
  setMinInterval(value) {
    if (Number.isInteger(value) && value > 0) this.minIntervalMs = value
  }

  entryFor(key, presetId) {
    let entry = this.entries.get(key)
    if (entry === undefined) {
      entry = { key, presetId, defs: [], metrics: new Map(), lastAt: 0, lastAttemptAt: 0, failures: 0, inFlight: null, error: null }
      this.entries.set(key, entry)
    }
    return entry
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

  /**
   * Refresh every source that is due, then return a snapshot.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} presetsById
   * @param {Record<string, any>} env
   * @param {{force?: boolean, signal?: AbortSignal}} [options]
   */
  async refresh(defs: any[], presetsById: Map<string, any>, env: Record<string, any>, options: { force?: boolean, signal?: AbortSignal } = {}) {
    const force = options.force === true
    const groups = new Map()
    for (const def of defs) {
      const preset = presetsById.get(def.preset)
      if (preset === undefined) continue
      const key = `${def.preset}|${preset.sourceKey(def)}`
      if (!groups.has(key)) groups.set(key, { defs: [], preset })
      groups.get(key).defs.push(def)
    }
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
        if (now - reference < this.minIntervalMs) return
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