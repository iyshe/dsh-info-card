/** Platform-neutral metric result builders shared by every adapter. */
import { finalizeMetric } from './core/extract.ts'

/**
 * A neutral metric carrying a status and no numeric value.
 * @param {Record<string, any>} def
 * @param {string} status
 * @param {number} at
 * @param {Record<string, any>} [extra]
 */
export function blank(def: any, status: string, at: number, extra?: Record<string, any>) {
  return {
    id: def.id,
    label: def.label,
    platform: def.platform,
    kind: def.format?.kind ?? 'text',
    display: def.display ?? { type: 'text' },
    format: def.format ?? {},
    status,
    text: status === 'link' ? 'link' : '—',
    fetchedAt: at,
    ...extra,
  }
}

/**
 * Mark every definition unconfigured with a shared reason.
 * @param {Array<Record<string, any>>} defs
 * @param {string} reason
 * @param {number} at
 * @param {string} [link]
 */
export function unconfigured(defs: any[], reason: string, at: number, link?: string) {
  const map = new Map()
  for (const def of defs) map.set(def.id, blank(def, 'unconfigured', at, { reason, link: link ? { url: link } : undefined }))
  return map
}

/**
 * Mark every definition failed with the same error.
 * @param {Array<Record<string, any>>} defs
 * @param {{code?: string, message?: string}} error
 * @param {number} at
 */
export function failed(defs: any[], error: { code?: string, message?: string }, at: number) {
  const map = new Map()
  for (const def of defs) {
    map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'error', message: error.message ?? 'request failed' } }))
  }
  return map
}

/**
 * Build link metrics for platforms that expose only a usage page.
 * @param {Array<Record<string, any>>} defs
 * @param {number} at
 * @param {string} fallback
 */
export function linkMetrics(defs: any[], at: number, fallback: string) {
  const map = new Map()
  for (const def of defs) {
    map.set(def.id, finalizeMetric(def, { link: def.link?.url ?? fallback }, at))
  }
  return map
}
