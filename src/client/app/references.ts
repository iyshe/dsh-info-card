/** Client-side helpers for `{ ref }` field values; mirrors the Host's union. */

const REF_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/** @param {unknown} value @returns {boolean} */
export function isReference(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  const candidate = value as { ref?: unknown }
  return keys.length === 1 && keys[0] === 'ref' && typeof candidate.ref === 'string' && REF_ID.test(candidate.ref)
}

/** @param {unknown} value @returns {string|undefined} */
export function referenceIdOf(value) {
  return isReference(value) ? value.ref : undefined
}

/**
 * Whether referencing `refId` from the candidate would close a loop back to it.
 * The caller passes the graph with the current draft substituted for the
 * candidate, so unsaved edits are included.
 * @param {Array<Record<string, any>>} defs
 * @param {string} candidateId
 * @param {string} refId
 * @returns {boolean}
 */
export function wouldCreateCycle(defs, candidateId, refId) {
  const byId: Map<string, Record<string, any>> = new Map((defs ?? []).map(def => [def.id, def]))
  const seen = new Set()
  function reaches(id) {
    if (id === candidateId) return true
    if (seen.has(id)) return false
    seen.add(id)
    const def = byId.get(id)
    if (def === undefined) return false
    for (const value of Object.values(def.fields ?? {})) {
      const ref = referenceIdOf(value)
      if (ref !== undefined && reaches(ref)) return true
    }
    return false
  }
  return reaches(refId)
}
