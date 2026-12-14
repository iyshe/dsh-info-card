/** Per-source scheduling: single-flight, per-metadata interval, backoff, shared results, references. */
import { dependencyLevels, referenceValue, refsOf, resolveView } from './core/references.ts'
import { blank } from './metric-result.ts'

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
  /** Last metric per metadata id, independent of the source key it came from. */
  latest: Map<string, any>

  /** @param {{now?: () => number, backoffMs?: number[]}} [options] */
  constructor(options: { now?: () => number, backoffMs?: number[] } = {}) {
    this.now = options.now ?? (() => Date.now())
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF
    this.entries = new Map()
    this.latest = new Map()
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

  /** The text a reference may borrow from the last good metric of one id. */
  valueText(id) {
    return referenceValue(this.latest.get(id))
  }

  /** Last metric for an id, when one was ever fetched. */
  cachedMetric(id) {
    return this.latest.get(id)
  }

  /**
   * Replace references with their donor's last good text. Shared by snapshot,
   * refresh, nextDueAt and the test handler so every path resolves the same way.
   * @param {Array<Record<string, any>>} defs
   */
  resolveDefs(defs) {
    return resolveView(defs, id => this.valueText(id))
  }

  /**
   * @param {Array<Record<string, any>>} defs - definitions in display order.
   * @param {Map<string, Record<string, any>>} presetsById
   * @returns {{metrics: object[], sources: object[]}}
   */
  snapshot(defs, presetsById) {
    const now = this.now()
    const view = this.resolveDefs(defs)
    const blockedById = new Map(view.blocked.map(entry => [entry.def.id, entry]))
    const resolvedById = new Map(view.defs.map(def => [def.id, def]))
    const metrics = []
    for (const def of defs) {
      const blocked = blockedById.get(def.id)
      if (blocked !== undefined) {
        metrics.push(blank(def, 'unconfigured', now, { reason: blocked.reason, missing: blocked.missing }))
        continue
      }
      const preset = presetsById.get(def.preset)
      if (preset === undefined) {
        metrics.push({ ...blankLoading(def), status: 'error', error: { code: 'unknown-preset', message: 'unknown preset' } })
        continue
      }
      metrics.push(this.latest.get(def.id) ?? blankLoading(resolvedById.get(def.id) ?? def))
    }
    const groups = this.groups(view.defs, presetsById)
    const sources = [...groups.values()].map(group => {
      const entry = this.entryFor(group.key, group.preset.id)
      entry.defs = group.defs
      return {
        key: entry.key,
        preset: entry.presetId,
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
   * Earliest moment any configured source becomes due, or now when nothing was
   * fetched yet. Blocked consumers follow their nearest fetchable donor.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} presetsById
   */
  nextDueAt(defs, presetsById) {
    const now = this.now()
    const view = this.resolveDefs(defs)
    const groups = this.groups(view.defs, presetsById)
    const blockedById = new Map(view.blocked.map(entry => [entry.def.id, entry]))
    const byId = new Map(defs.map(def => [def.id, def]))
    let next = Number.POSITIVE_INFINITY
    let measured = false

    const nextAttemptOf = (donor) => {
      const preset = presetsById.get(donor.preset)
      if (preset === undefined) return undefined
      const key = `${donor.preset}|${preset.sourceKey(donor)}`
      const entry = this.entries.get(key)
      const reference = entry === undefined ? 0 : (entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt)
      const interval = entry !== undefined && entry.failures > 0
        ? this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
        : minIntervalOf([donor])
      return (reference > 0 ? reference : now) + interval
    }

    // A blocked consumer fetches nothing; it wakes when the root fetchable donor
    // is next attempted. Deleted targets contribute no wake-up, so a permanent
    // missing reference does not spin the client.
    const donorDue = (id, trail) => {
      if (trail.has(id)) return undefined
      const donor = byId.get(id)
      if (donor === undefined) return undefined
      const blocked = blockedById.get(id)
      if (blocked !== undefined) {
        let nested
        for (const missing of blocked.missing) {
          const value = donorDue(missing, new Set(trail).add(id))
          if (value !== undefined) nested = Math.min(nested ?? Number.POSITIVE_INFINITY, value)
        }
        return nested
      }
      return nextAttemptOf(donor)
    }

    for (const group of groups.values()) {
      const entry = this.entries.get(group.key)
      const reference = entry === undefined ? 0 : (entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt)
      const interval = entry !== undefined && entry.failures > 0
        ? this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
        : minIntervalOf(group.defs)
      next = Math.min(next, (reference > 0 ? reference : now) + interval)
      measured = true
    }
    for (const blocked of view.blocked) {
      for (const missing of blocked.missing) {
        const value = donorDue(missing, new Set())
        if (value === undefined) continue
        next = Math.min(next, value)
        measured = true
      }
    }
    if (!measured) return now + 60_000
    return Number.isFinite(next) ? next : now + 60_000
  }

  /**
   * Refresh every source that is due, then return a snapshot.
   *
   * Dependencies are fetched in waves: literal-only definitions first, then the
   * definitions that reference them, and so on. A consumer sees the donor text
   * written by the wave before it; blocked definitions never reach an adapter.
   * @param {Array<Record<string, any>>} defs
   * @param {Map<string, Record<string, any>>} presetsById
   * @param {Record<string, any>} env
   * @param {{force?: boolean, signal?: AbortSignal, only?: Set<string>}} [options]
   */
  async refresh(defs: any[], presetsById: Map<string, any>, env: Record<string, any>, options: { force?: boolean, signal?: AbortSignal, only?: Set<string> } = {}) {
    const force = options.force === true
    const only = options.only !== undefined && options.only.size > 0 ? options.only : undefined
    // A scoped pass fetches only the requested definitions (and whatever the
    // handler added for references), but still returns and prunes against the
    // full document so no other source loses its timestamps.
    const fetchDefs = only === undefined ? defs : defs.filter(def => only.has(def.id))
    if (fetchDefs.length === 0) return this.snapshot(defs, presetsById)
    const { levels } = dependencyLevels(fetchDefs)
    const maxLevel = fetchDefs.reduce((max, def) => Math.max(max, levels.get(def.id) ?? 0), 0)
    const donorIds = new Set()
    for (const def of fetchDefs) {
      for (const ref of refsOf(def)) donorIds.add(ref.id)
    }
    // A forced pass must not fetch the same group twice: early waves only carry
    // donors, and the final wave repeats keys already fetched above unless a
    // later-resolved member joined them.
    const fetchedKeys = new Set()

    const fetchWave = async (wave) => {
      if (wave.length === 0) return
      const groups = this.groups(wave, presetsById)
      await Promise.all([...groups.entries()].map(async ([key, group]) => {
        const entry = this.entryFor(key, group.preset.id)
        entry.defs = group.defs
        if (entry.inFlight !== null) {
          await entry.inFlight
          return
        }
        const now = this.now()
        const reference = entry.lastAttemptAt > 0 ? entry.lastAttemptAt : entry.lastAt
        // A group fetched earlier in this pass may have gained a member that
        // resolved in a later wave (a literal sharing a resolved city). Such a
        // def has no metric yet, so the group must be fetched again.
        const missingMember = group.defs.some(def => !entry.metrics.has(def.id))
        if (fetchedKeys.has(key) && !missingMember) return
        if (!force && reference > 0 && !missingMember) {
          if (now - reference < minIntervalOf(group.defs)) return
          if (entry.failures > 0) {
            const delay = this.backoffMs[Math.min(entry.failures - 1, this.backoffMs.length - 1)]
            if (now - reference < delay) return
          }
        }
        fetchedKeys.add(key)
        entry.lastAttemptAt = now
        entry.inFlight = (async () => {
          try {
            const result = await group.preset.read(group.defs, env, options.signal)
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
    }

    // Early waves carry only the donors another definition needs. Deferring the
    // rest to the final wave lets a literal and a reference that resolve to the
    // same source share a single request instead of racing in separate waves.
    for (let level = 0; level < maxLevel; level++) {
      const view = this.resolveDefs(fetchDefs)
      await fetchWave(view.defs.filter(def => (levels.get(def.id) ?? 0) === level && donorIds.has(def.id)))
    }
    const finalView = this.resolveDefs(fetchDefs)
    await fetchWave(finalView.defs)
    const known = new Set([...this.groups(defs, presetsById).keys()])
    for (const key of [...this.entries.keys()]) {
      if (!known.has(key)) this.entries.delete(key)
    }
    return this.snapshot(defs, presetsById)
  }
}
