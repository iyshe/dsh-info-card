/**
 * Parse Volcengine Ark's control-plane `GetCodingPlanUsage` reply.
 *
 * The control plane answers `{ ResponseMetadata, Result }`. `Result.QuotaUsage`
 * carries one window per level (`session`, `weekly`, `monthly`) with the share
 * used and the next reset; a platform that is not on a plan answers with an
 * empty list. Errors arrive as `ResponseMetadata.Error` and are classified into
 * stable codes so the adapter can tell a credential problem from a signature or
 * a throttle.
 */

/** The window levels Ark reports, in display order. */
export const ARK_LEVELS = ['session', 'weekly', 'monthly']

/**
 * A reset as Ark gives it: epoch seconds (Coding Plan), milliseconds (Agent
 * Plan) or an RFC 3339 string. Normalized to epoch milliseconds.
 * @param {unknown} value
 * @returns {number|undefined}
 */
export function arkResetAt(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : undefined
  if (number === undefined || !Number.isFinite(number) || number <= 0) return undefined
  // 1e11 seconds is the year 5138; 1e11 milliseconds is 1973.
  return number < 1e11 ? Math.round(number * 1000) : Math.round(number)
}

/**
 * `Percent` may be a number or a string of one.
 * @param {unknown} value
 * @returns {number|undefined}
 */
export function arkPercent(value) {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : undefined
  return number !== undefined && Number.isFinite(number) ? number : undefined
}

/** @param {unknown} code @returns {string} */
export function classifyArkError(code) {
  const text = String(code ?? '').toLowerCase()
  if (text.includes('accesskey')) return 'ark-invalid-access-key'
  if (text.includes('signature')) return 'ark-signature'
  if (text.includes('accessdenied') || text.includes('forbidden') || text.includes('unauthorized') || text.includes('authfailure')) return 'ark-access-denied'
  if (text.includes('throttl') || text.includes('ratelimit') || text.includes('limit')) return 'ark-rate-limited'
  return 'ark-error'
}

/**
 * @typedef {{ level: string, percent: number, resetsAt?: number }} ArkWindow
 * @typedef {{ windows: ArkWindow[], error?: { code: string, message: string } }} ArkUsage
 */

/**
 * Decode one reply.
 * @param {unknown} payload - decoded JSON.
 * @returns {ArkUsage}
 */
export function parseArkUsage(payload) {
  if (payload === null || typeof payload !== 'object') {
    return { windows: [], error: { code: 'ark-invalid-response', message: 'response is not an object' } }
  }
  const envelope = payload
  const error = envelope.ResponseMetadata?.Error ?? envelope.ResponseMetadata?.error
  if (error !== null && typeof error === 'object') {
    const code = String(error.Code ?? error.code ?? '')
    const message = String(error.Message ?? error.message ?? '')
    if (code !== '' || message !== '') {
      return { windows: [], error: { code: classifyArkError(code), message: message || code || 'control plane error' } }
    }
  }
  const result = envelope.Result ?? envelope.result
  if (result === null || result === undefined || typeof result !== 'object') {
    return { windows: [], error: { code: 'ark-invalid-response', message: 'response carries no Result' } }
  }
  const quota = result.QuotaUsage ?? result.quotaUsage
  if (quota === undefined || quota === null) return { windows: [] }
  if (!Array.isArray(quota)) {
    return { windows: [], error: { code: 'ark-invalid-response', message: 'QuotaUsage is not an array' } }
  }
  const windows = []
  for (const entry of quota) {
    if (entry === null || typeof entry !== 'object') continue
    const level = String(entry.Level ?? entry.level ?? '').toLowerCase()
    if (!ARK_LEVELS.includes(level)) continue
    const percent = arkPercent(entry.Percent ?? entry.percent)
    if (percent === undefined) continue
    const resetsAt = arkResetAt(entry.ResetTimestamp ?? entry.resetTimestamp ?? entry.ResetTime ?? entry.resetTime)
    windows.push(resetsAt === undefined ? { level, percent } : { level, percent, resetsAt })
  }
  return { windows }
}
