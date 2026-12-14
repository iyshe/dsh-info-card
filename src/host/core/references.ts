/**
 * Field references between metadata definitions.
 *
 * A built-in interface's text field may hold `{ ref: '<metadata id>' }` instead
 * of a literal. This module owns the shape, the resolution view and the cycle
 * checks; the scheduler applies the view before grouping, and handlers use the
 * checks at save/delete time. It has no I/O and no imports, so both sides can
 * call it from tests and from the Host.
 */

const REF_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * @param {unknown} value
 * @returns {boolean} whether the value is a reference object.
 */
export function isReference(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  const candidate = value as { ref?: unknown }
  return keys.length === 1 && keys[0] === 'ref' && typeof candidate.ref === 'string' && REF_ID.test(candidate.ref)
}

/** @param {unknown} value @returns {string|undefined} */
function refIdOf(value) {
  return isReference(value) ? value.ref : undefined
}

/**
 * @param {Record<string, any>} def
 * @returns {Array<{field: string, id: string}>} the definition's field references.
 */
export function refsOf(def) {
  const refs = []
  for (const [field, value] of Object.entries(def?.fields ?? {})) {
    const id = refIdOf(value)
    if (id !== undefined) refs.push({ field, id })
  }
  return refs
}

/**
 * Direct reference counts, keyed by the referenced metadata id.
 * @param {Array<Record<string, any>>} defs
 * @returns {Record<string, number>}
 */
export function refCountsOf(defs) {
  const counts = {}
  for (const def of defs ?? []) {
    for (const ref of refsOf(def)) counts[ref.id] = (counts[ref.id] ?? 0) + 1
  }
  return counts
}

/**
 * The text a metric can lend to a reference. Only a current, non-link value is
 * usable: a failed first fetch, a loading placeholder and the `—` placeholder
 * are not values. A stale metric keeps `status: 'ok'` with the scheduler's
 * `stale` flag, so its last good text stays usable.
 * @param {Record<string, any>|undefined} metric
 * @returns {string|undefined}
 */
export function referenceValue(metric) {
  if (metric === null || typeof metric !== 'object') return undefined
  if (metric.kind === 'link' || metric.format?.kind === 'link') return undefined
  if (metric.status === 'loading' || metric.status === 'error' || metric.status === 'unconfigured' || metric.status === 'link') return undefined
  if (typeof metric.text !== 'string') return undefined
  const text = metric.text.trim()
  return text === '' || text === '—' || text === 'link' ? undefined : text
}

/**
 * Reference depth per definition: a literal-only item is level 0, an item that
 * references it is level 1, and so on. Items in a reference cycle are reported
 * separately; they are never fetched.
 * @param {Array<Record<string, any>>} defs
 * @returns {{levels: Map<string, number>, cyclic: Set<string>}}
 */
export function dependencyLevels(defs) {
  const byId: Map<string, Record<string, any>> = new Map((defs ?? []).map(def => [def.id, def]))
  const levels = new Map()
  const cyclic = new Set()
  const stack = []
  const state = new Map()

  function levelOf(id) {
    const seenState = state.get(id)
    if (seenState === 'done') return levels.get(id)
    if (seenState === 'visiting') {
      const at = stack.indexOf(id)
      for (const node of stack.slice(at)) cyclic.add(node)
      return 0
    }
    if (!byId.has(id)) return 0
    state.set(id, 'visiting')
    stack.push(id)
    let level = 0
    for (const ref of refsOf(byId.get(id))) {
      if (!byId.has(ref.id)) continue
      level = Math.max(level, levelOf(ref.id) + 1)
    }
    stack.pop()
    state.set(id, 'done')
    if (cyclic.has(id)) level = 0
    levels.set(id, level)
    return level
  }

  for (const def of byId.values()) levelOf(def.id)
  return { levels, cyclic }
}

/**
 * A cycle that includes `id`, if the candidate would create one. Every ref path
 * from the candidate is followed; the first path back to the candidate wins so
 * the editor can name the field that closes the loop.
 * @param {Array<Record<string, any>>} defs
 * @param {string} id
 * @returns {{field: string, path: string[]}|undefined}
 */
export function findReferenceCycle(defs, id) {
  const byId: Map<string, Record<string, any>> = new Map((defs ?? []).map(def => [def.id, def]))
  const candidate = byId.get(id)
  if (candidate === undefined) return undefined

  function reach(node, trail) {
    if (node === id) return [id]
    if (trail.has(node)) return undefined
    const def = byId.get(node)
    if (def === undefined) return undefined
    const next = new Set(trail)
    next.add(node)
    for (const ref of refsOf(def)) {
      const path = reach(ref.id, next)
      if (path !== undefined) return [node, ...path]
    }
    return undefined
  }

  for (const ref of refsOf(candidate)) {
    if (ref.id === id) return { field: ref.field, path: [id, id] }
    const path = reach(ref.id, new Set([id]))
    if (path !== undefined) return { field: ref.field, path: [id, ...path] }
  }
  return undefined
}

/**
 * Replace references with resolved literals. A definition whose donor is
 * missing, has no usable value or is itself blocked stays out of `defs` and is
 * reported in `blocked`; it must not be fetched.
 * @param {Array<Record<string, any>>} defs
 * @param {(id: string) => string|undefined} valueOf
 * @returns {{defs: Array<Record<string, any>>, blocked: Array<{def: Record<string, any>, missing: string[], reason: string}>}}
 */
export function resolveView(defs, valueOf) {
  const byId: Map<string, Record<string, any>> = new Map((defs ?? []).map(def => [def.id, def]))
  const { cyclic } = dependencyLevels(defs)
  const cache = new Map()
  const resolved = []
  const blocked = []
  const read = typeof valueOf === 'function' ? valueOf : () => undefined

  function viewOf(def) {
    if (cache.has(def.id)) return cache.get(def.id)
    if (cyclic.has(def.id)) {
      const cycleView = { blocked: true, missing: [def.id], reason: 'reference-cycle' }
      cache.set(def.id, cycleView)
      return cycleView
    }
    const fields = {}
    const missing = []
    for (const [field, value] of Object.entries(def.fields ?? {})) {
      const refId = refIdOf(value)
      if (refId === undefined) {
        fields[field] = value
        continue
      }
      const donor = byId.get(refId)
      if (donor === undefined) {
        missing.push(refId)
        continue
      }
      const donorView = viewOf(donor)
      if (donorView.blocked) {
        missing.push(refId)
        continue
      }
      const text = read(donor.id)
      if (text === undefined) {
        missing.push(refId)
        continue
      }
      fields[field] = text
    }
    const view = missing.length === 0
      ? { blocked: false, def: { ...def, fields } }
      : { blocked: true, missing: [...new Set(missing)], reason: 'missing-input' }
    cache.set(def.id, view)
    return view
  }

  for (const def of defs ?? []) {
    const view = viewOf(def)
    if (view.blocked) blocked.push({ def, missing: view.missing, reason: view.reason })
    else resolved.push(view.def)
  }
  return { defs: resolved, blocked }
}
