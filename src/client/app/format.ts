/** Pure formatting helpers for metric values and timestamps. */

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
