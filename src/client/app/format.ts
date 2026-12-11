/** Pure formatting helpers for metric values and timestamps. */
import { cardAnchor } from './constants.ts'
import { sizeLabel } from '../components/scale.ts'

export function relative(t, timestamp, now) {
  if (!timestamp) return ''
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 60) return t('justNow')
  if (seconds < 3600) return `${Math.round(seconds / 60)}${t('minutesAgo')}`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}${t('hoursAgo')}`
  return `${Math.round(seconds / 86400)}${t('daysAgo')}`
}

export function compact(value) {
  const abs = Math.abs(value)
  if (abs >= 1000000) return `${(value / 1000000).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 10000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(value))
}

export function remainingText(metric, t) {
  if (typeof metric.limit === 'number' && typeof metric.value === 'number') return compact(metric.limit - metric.value)
  return undefined
}

export function countdown(resetsAt, now, t) {
  if (resetsAt === undefined || resetsAt === null) return undefined
  const target = typeof resetsAt === 'number' ? resetsAt : Date.parse(String(resetsAt))
  if (!Number.isFinite(target)) return undefined
  const seconds = Math.max(0, Math.round((target - now) / 1000))
  if (seconds <= 0) return t('justNow')
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h${Math.floor((seconds % 3600) / 60)}m`
  return `${Math.floor(seconds / 86400)}d`
}

export function toneFor(percent: any, options: any, _t?: any) {
  const thresholds = Array.isArray(options?.thresholds) ? options.thresholds : []
  if (thresholds.length === 0) return 'var(--dsw-alias-brand-primary)'
  if (thresholds.length > 1 && percent >= thresholds[thresholds.length - 1]) return 'var(--dsw-alias-state-error-primary)'
  if (percent >= thresholds[0]) return 'var(--dsw-alias-state-warn-primary)'
  return 'var(--dsw-alias-brand-primary)'
}

/** Statuses that ask the person to act: not signed in, or the fetch failed. */
const ATTENTION_STATUSES = ['unconfigured', 'error']

/** Tone of a status, for the dot rendered beside a metadata row. */
export function statusTone(status: string | undefined): string {
  if (status === 'ok' || status === 'link') return 'ok'
  if (status === 'unconfigured') return 'warn'
  if (status === 'error') return 'error'
  return 'idle'
}

/** Snapshot statuses keyed by metadata id. */
function statusById(snapshot: any): Map<string, string> {
  return new Map((snapshot?.metrics ?? []).map((metric: any) => [metric.id, metric.status]))
}

/**
 * Counts for the page summary line: metadata, cards, and the items that ask for
 * attention. `layout` is optional so callers that only have definitions still get
 * the metadata counts.
 */
export function summarize(definitions: any, snapshot: any, layout?: any) {
  const defs = definitions?.defs ?? []
  const statuses = statusById(snapshot)
  let attention = 0
  for (const def of defs) if (statuses.get(def.id) === ATTENTION_STATUSES[0] || statuses.get(def.id) === ATTENTION_STATUSES[1]) attention += 1
  return { metrics: defs.length, cards: layout?.cards?.length ?? 0, attention }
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

/** Where a card sits, in words: a zone, a slot, or a free position. */
export function anchorLabel(card: any, t: (key: string) => string): string {
  const anchor = cardAnchor(card)
  if (anchor.kind === 'slot') {
    const keys = {
      'shell.bottom': 'slotBottom',
      'conversation.input.dock': 'slotInputDock',
      'conversation.composer.dock': 'slotComposerDock',
      'sidebar.footer.action': 'slotSidebarFooter',
    }
    return t(keys[anchor.slot] ?? 'anchorSlot')
  }
  if (anchor.kind === 'free') return t('freePosition')
  const zones = {
    'top-left': 'zoneTopLeft',
    'top-right': 'zoneTopRight',
    'bottom-left': 'zoneBottomLeft',
    'bottom-right': 'zoneBottomRight',
  }
  return t(zones[anchor.zone] ?? 'anchorFloating')
}

/** One line under a card tile: how many metadata items, the size, where it sits. */
export function cardSummary(card: any, metricCount: number, t: (key: string) => string): string {
  return `${metricCount} ${t('cardSummaryItems')} · ${sizeLabel(card, t('widthAuto'))} · ${anchorLabel(card, t)}`
}

/** Whether the settings draft differs from the stored policy. */
export function settingsDirty(settings: any, draft: any): boolean {
  return draft.refreshMinIntervalMs !== settings?.refreshMinIntervalMs
    || draft.timeoutMs !== settings?.timeoutMs
    || draft.allowHttp !== (settings?.allowHttp === true)
}
