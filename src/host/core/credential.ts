/** Credential reference helpers shared by the Host channel and the platform editor. */

/** DSH credential references are POSIX shell identifiers: letters, digits and underscores. */
export const CREDENTIAL_REF = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** @param {unknown} ref @returns {boolean} whether the reference can be resolved at all. */
export function isCredentialRef(ref) {
  return typeof ref === 'string' && CREDENTIAL_REF.test(ref)
}

/**
 * Default reference for a platform id: ids may contain hyphens, references may not.
 * @param {string} id - platform id.
 * @returns {string} a valid, stable reference such as `IC_OPENROUTER`.
 */
export function secretRefFor(id) {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  return `IC_${cleaned}`.slice(0, 64)
}

/**
 * A stable reference for one secret parameter of a platform instance.
 * @param {string} platformId @param {string} key
 */
export function secretRefForParam(platformId, key) {
  const base = String(platformId ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  const suffix = String(key ?? '').replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()
  return `IC_${base}_${suffix}`.slice(0, 64)
}
