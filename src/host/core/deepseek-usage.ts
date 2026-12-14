/**
 * Parse DeepSeek's private Platform usage endpoints.
 *
 * The Platform usage page reads `GET /api/v0/usage/by_api_key/amount` and
 * `.../cost` with a session token (`x-dsh-auth-token`, not an API key). Both
 * answer an envelope `{ code, data: { biz_code, biz_msg, biz_data } }` with
 * hourly buckets for one day and daily buckets for a range. This module owns
 * only the arithmetic and the window: it has no I/O and no clock.
 *
 * Verified against a live account on 2026-12-14; see
 * `openspec/changes/add-deepseek-usage-and-ark-platform/notes/phase0-verification.md`.
 */
import { toNumber } from './format.ts'

/** DeepSeek accepts an offset that is a multiple of 900s within these bounds. */
const TZ_STEP = 900
const TZ_MIN = -43_200
const TZ_MAX = 50_400
const DAY_SECONDS = 86_400

/**
 * Normalize a UTC offset the way the Platform page does: the request `tz` is a
 * whole hour, and the window shifts by the remaining minutes so the range still
 * starts at local midnight.
 * @param {number} offsetSeconds - the host's offset east of UTC.
 * @returns {{tz: number, shift: number}}
 */
export function alignTimezone(offsetSeconds) {
  const value = Number.isFinite(offsetSeconds) ? Math.trunc(offsetSeconds) : 0
  const clamped = Math.max(TZ_MIN, Math.min(TZ_MAX, value))
  const aligned = Math.round(clamped / TZ_STEP) * TZ_STEP
  const tz = Math.floor(aligned / 3600) * 3600
  return { tz, shift: aligned - tz }
}

/**
 * The window the adapter asks for.
 * - `today`: the host's local midnight through the next local midnight.
 * - `month`: the local first of the month through the end of today.
 * @param {number} nowMs
 * @param {number} offsetSeconds
 * @param {'today'|'month'} window
 * @returns {{start: number, end: number, tz: number}}
 */
export function usageWindow(nowMs, offsetSeconds, window) {
  const offset = Number.isFinite(offsetSeconds) ? Math.trunc(offsetSeconds) : 0
  const { tz, shift } = alignTimezone(offset)
  const local = new Date(nowMs + offset * 1000)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth()
  const day = local.getUTCDate()
  const todayStart = Date.UTC(year, month, day)
  const rangeStart = window === 'month' ? Date.UTC(year, month, 1) : todayStart
  // The range must end at the end of a whole day, never at `now`: the endpoint
  // rejects a partial day with INVALID_PARAM.
  return {
    start: Math.round((rangeStart - offset * 1000) / 1000) + shift,
    end: Math.round((todayStart - offset * 1000) / 1000) + shift + DAY_SECONDS,
    tz,
  }
}

/**
 * Decode the shared envelope into its payload or a stable error.
 * @param {unknown} payload
 * @returns {{data: Record<string, any>}|{error: {code: string, message: string}}}
 */
export function parseUsageEnvelope(payload) {
  if (payload === null || typeof payload !== 'object') {
    return { error: { code: 'invalid-response', message: 'response is not an object' } }
  }
  const body = payload
  if (body.code === 40_002) return { error: { code: 'not-signed-in', message: body.msg ?? 'missing token' } }
  if (body.code === 40_003) return { error: { code: 'token-invalid', message: body.msg ?? 'authorization failed' } }
  if (body.code !== 0) return { error: { code: 'usage-error', message: body.msg ?? `code ${body.code}` } }
  const envelope = body.data
  if (envelope === null || typeof envelope !== 'object') {
    return { error: { code: 'invalid-response', message: 'response carries no data' } }
  }
  if (envelope.biz_code !== 0) {
    const message = String(envelope.biz_msg ?? '')
    return {
      error: {
        code: message === 'INVALID_PARAM' ? 'invalid-window' : 'usage-error',
        message: message || `biz_code ${envelope.biz_code}`,
      },
    }
  }
  const data = envelope.biz_data
  if (data === null || typeof data !== 'object') {
    return { error: { code: 'invalid-response', message: 'response carries no usage payload' } }
  }
  return { data }
}

/** @param {Record<string, any>} series @returns {Record<string, any>} */
function keyOf(series) {
  return series?.api_key ?? {}
}

/**
 * Whether one series belongs to a scope.
 * @param {Record<string, any>} series
 * @param {'account'|'dsh'|'key'} scope
 * @param {string|undefined} trackingId
 */
export function seriesMatches(series, scope, trackingId) {
  if (scope === 'account') return true
  if (scope === 'dsh') return keyOf(series).key_type === 'DSH'
  if (scope === 'key') return typeof trackingId === 'string' && trackingId !== '' && keyOf(series).tracking_id === trackingId
  return false
}

/**
 * Sum the token buckets of the selected series. `REQUEST` and `FUNCTION_CALL`
 * are counts, not tokens; every `*_TOKEN` field is a token field.
 * @param {Record<string, any>} data - `biz_data` of an `amount` reply.
 * @param {'account'|'dsh'|'key'} scope
 * @param {string} [trackingId]
 * @returns {{value: number, matched: number}}
 */
export function aggregateTokens(data, scope, trackingId) {
  let value = 0
  let matched = 0
  for (const list of [data?.series, data?.function_series]) {
    for (const series of Array.isArray(list) ? list : []) {
      if (!seriesMatches(series, scope, trackingId)) continue
      matched += 1
      for (const bucket of Array.isArray(series.buckets) ? series.buckets : []) {
        const usage = bucket?.usage
        if (usage === null || typeof usage !== 'object') continue
        for (const [name, amount] of Object.entries(usage)) {
          if (!name.endsWith('_TOKEN')) continue
          const number = toNumber(amount)
          if (number !== undefined) value += number
        }
      }
    }
  }
  return { value, matched }
}

/**
 * Sum the cost buckets of the selected series. A reply groups its series by
 * currency; CNY wins when present, otherwise the first group is used.
 * @param {Record<string, any>} data - `biz_data` of a `cost` reply.
 * @param {'account'|'dsh'|'key'} scope
 * @param {string} [trackingId]
 * @returns {{value: number, currency: string, matched: number}}
 */
export function aggregateCost(data, scope, trackingId) {
  const groups = Array.isArray(data?.data) ? data.data.filter(entry => entry !== null && typeof entry === 'object') : []
  const group = groups.find(entry => entry.currency === 'CNY') ?? groups[0]
  if (group === undefined) return { value: 0, currency: 'CNY', matched: 0 }
  let value = 0
  let matched = 0
  for (const list of [group.series, group.function_series]) {
    for (const series of Array.isArray(list) ? list : []) {
      if (!seriesMatches(series, scope, trackingId)) continue
      matched += 1
      for (const bucket of Array.isArray(series.buckets) ? series.buckets : []) {
        const amount = toNumber(bucket?.cost)
        if (amount !== undefined) value += amount
      }
    }
  }
  return { value, currency: typeof group.currency === 'string' ? group.currency : 'CNY', matched }
}
