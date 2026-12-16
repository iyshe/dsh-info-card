/** Pure formatting helpers for metric values and timestamps. */

export function relative(t, timestamp, now) {
  if (!timestamp) return ''
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 60) return t('justNow')
  if (seconds < 3600) return `${Math.round(seconds / 60)}${t('minutesAgo')}`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}${t('hoursAgo')}`
  return `${Math.round(seconds / 86400)}${t('daysAgo')}`
}

const VALUE_COLORS = {
  primary: 'var(--dsw-alias-brand-primary)',
  secondary: 'var(--dsw-alias-label-secondary)',
  danger: 'var(--dsw-alias-state-error-primary)',
  warn: 'var(--dsw-alias-state-warn-primary)',
  success: 'var(--dsw-alias-state-success-primary)',
}

export const GAUGE_SIZES = ['mini', 'small', 'default', 'large'] as const
export const DEFAULT_GAUGE_SIZE = 'small'
export const GAUGE_SIZE_PX = { mini: 16, small: 48, default: 64, large: 80 } as const

export function isGaugeSize(value: unknown): value is typeof GAUGE_SIZES[number] {
  return typeof value === 'string' && (GAUGE_SIZES as readonly string[]).includes(value)
}

/** Effective gauge size: an absent or unknown size means the small default. */
export function gaugeSizeOf(display: any) {
  return isGaugeSize(display?.size) ? display.size : DEFAULT_GAUGE_SIZE
}

/** Map a script color (theme name or hex) to the actual client color. */
export function valueColor(color: unknown, displayType: string): string | undefined {
  if (typeof color === 'string' && color.startsWith('#')) return color
  if (typeof color === 'string' && Object.prototype.hasOwnProperty.call(VALUE_COLORS, color)) {
    return VALUE_COLORS[color]
  }
  if (displayType === 'bar' || displayType === 'gauge') return 'var(--dsw-alias-brand-primary)'
  return undefined
}

/** Percentage label rendered beside a bar; the bar value itself stays 0..1. */
export function barPercentText(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const percent = Math.max(0, Math.min(1, value)) * 100
  const rounded = Math.round(percent * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`
}

/** Statuses that ask the person to act: not signed in, or the fetch failed. */
const ATTENTION_STATUSES = ['unconfigured', 'error']

/** Tone of a status, for the dot rendered beside a metadata row. */
export function statusTone(status: string | undefined): string {
  if (status === 'ok') return 'ok'
  if (status === 'unconfigured') return 'warn'
  if (status === 'error') return 'error'
  return 'idle'
}

/** Snapshot statuses keyed by metadata id. */
function statusById(snapshot: any): Map<string, string> {
  return new Map((snapshot?.metrics ?? []).map((metric: any) => [metric.id, metric.status]))
}

/**
 * Counts for the page summary line: user metadata, cards, and the user items that
 * ask for attention. Built-in items are counted separately: the summary must not
 * inflate with the catalog, but the built-in group still reports its own failures.
 * `layout` is optional so callers that only have definitions still get the
 * metadata counts.
 */
export function summarize(definitions: any, snapshot: any, layout?: any) {
  const defs = definitions?.defs ?? []
  const statuses = statusById(snapshot)
  let metrics = 0
  let attention = 0
  let builtin = 0
  let builtinAttention = 0
  for (const def of defs) {
    const status = statuses.get(def.id)
    const needsAttention = status === ATTENTION_STATUSES[0] || status === ATTENTION_STATUSES[1]
    if (def.locked === true) {
      builtin += 1
      if (needsAttention) builtinAttention += 1
      continue
    }
    metrics += 1
    if (needsAttention) attention += 1
  }
  return { metrics, cards: layout?.cards?.length ?? 0, attention, builtin, builtinAttention }
}

/** The metadata items the attention filter keeps. */
export function attentionDefs(defs: any[], snapshot: any) {
  const statuses = statusById(snapshot)
  return (defs ?? []).filter(def => {
    const status = statuses.get(def.id)
    return status === ATTENTION_STATUSES[0] || status === ATTENTION_STATUSES[1]
  })
}

/** Keys that activate a row the way a click does. */
export function isRowActivation(key: string | undefined): boolean {
  return key === 'Enter' || key === ' '
}

/** Tone of a platform status, for the dot rendered beside a platform row. */
export function platformStatusTone(status: string | undefined): string {
  if (status === 'signed-in' || status === 'no-credentials' || status === 'ready') return 'ok'
  if (status === 'signed-out' || status === 'unverified' || status === 'missing-credentials') return 'warn'
  return 'idle'
}

/** Whether the settings draft differs from the stored policy. */
export function settingsDirty(settings: any, draft: any): boolean {
  return draft.timeoutMs !== settings?.timeoutMs
    || draft.allowHttp !== (settings?.allowHttp === true)
}

/** Clamp the delay before the next snapshot refresh: never tighter than 5s, never later than 60s. */
export function nextRefreshDelay(nextDueAt: number | undefined, now: number): number {
  if (!Number.isFinite(nextDueAt as number)) return 30_000
  return Math.min(60_000, Math.max(5_000, (nextDueAt as number) - now))
}
