/**
 * Built-in metadata catalog.
 *
 * These definitions are supplied by code and never persisted: a fresh install,
 * an emptied data directory and an upgraded install all see the same entries.
 * Their values are JS function scripts; live clock entries are rendered by the
 * client and are the only built-in exception. Only user-edited color functions
 * and gauge sizes are persisted, in the store's `builtinColors` and
 * `builtinGaugeSizes` maps.
 */
import { DEFAULT_GAUGE_SIZE, isGaugeSize } from './core/display.ts'
import { localize } from './presets/index.ts'

const RESERVED_ID = /^(sys|dsh)-/
const LEGACY_BALANCE_ID = 'ds-balance'
const TEXT = { type: 'text' }

export const LIVE_BUILTIN_IDS = ['sys-clock', 'sys-date', 'sys-weekday']

/** @param {string} id @returns {boolean} */
export function isReservedId(id) {
  return typeof id === 'string' && (RESERVED_ID.test(id) || id === LEGACY_BALANCE_ID)
}

/** @param {string} [locale] */
function picker(locale) {
  return { t: (en, zh) => localize({ en, zh }, locale ?? 'en') }
}

/** @param {string} [locale] @param {Record<string, string>} [builtinColors] @param {Record<string, string>} [builtinGaugeSizes] */
export function catalogDefs(locale = 'en', builtinColors = undefined, builtinGaugeSizes = undefined) {
  const { t } = picker(locale)
  const def = input => {
    const colorScript = builtinColors?.[input.id]
    const display = input.display?.type === 'gauge'
      ? {
        type: 'gauge',
        size: isGaugeSize(builtinGaugeSizes?.[input.id])
          ? builtinGaugeSizes[input.id]
          : isGaugeSize(input.display.size) ? input.display.size : DEFAULT_GAUGE_SIZE,
      }
      : (input.display ?? TEXT)
    return {
      platform: input.platform,
      ...(input.live === undefined ? { script: input.script } : { live: input.live }),
      display,
      ...(input.refresh === undefined ? {} : { refresh: { intervalSec: input.refresh } }),
      ...(typeof colorScript === 'string' && colorScript.trim() !== '' ? { colorScript } : {}),
      locked: true,
      id: input.id,
      label: input.label,
    }
  }

  return [
    def({ id: 'sys-clock', label: t('Time', '时间'), platform: 'system', live: 'time' }),
    def({ id: 'sys-date', label: t('Date', '日期'), platform: 'system', live: 'date' }),
    def({ id: 'sys-weekday', label: t('Weekday', '星期'), platform: 'system', live: 'weekday' }),
    def({ id: 'sys-ip', label: t('Public IP', '公网 IP'), platform: 'system', script: 'async function (ctx) { return await ctx.system.ip }', refresh: 300 }),
    def({ id: 'sys-hostname', label: t('Hostname', '主机名'), platform: 'system', script: 'async function (ctx) { return await ctx.system.hostname }', refresh: 300 }),
    def({ id: 'sys-local-ip', label: t('Local IP', '本地 IP'), platform: 'system', script: 'async function (ctx) { return await ctx.system.localIp }', refresh: 300 }),
    def({ id: 'sys-os', label: t('System', '系统'), platform: 'system', script: 'async function (ctx) { return await ctx.system.os }', refresh: 300 }),
    def({ id: 'sys-timezone', label: t('Timezone', '时区'), platform: 'system', script: 'async function (ctx) { return await ctx.system.timezone }', refresh: 300 }),
    def({ id: 'sys-location', label: t('Location', '位置'), platform: 'system', script: 'async function (ctx) { return await ctx.system.location }', refresh: 3600 }),
    def({ id: 'sys-cpu-usage', label: t('CPU usage', 'CPU 使用率'), platform: 'system', script: 'async function (ctx) { return await ctx.system.cpuUsage }', display: { type: 'gauge', size: 'small' }, refresh: 5 }),
    def({ id: 'sys-memory-usage', label: t('Memory usage', '内存使用率'), platform: 'system', script: 'async function (ctx) { return await ctx.system.memoryUsage }', display: { type: 'gauge', size: 'small' }, refresh: 5 }),

    def({ id: 'dsh-version', label: t('DSH version', 'DSH 版本'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.version }', refresh: 600 }),
    def({ id: 'dsh-profile', label: t('Runtime profile', '运行 profile'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.profile }', refresh: 600 }),
    def({ id: 'dsh-home', label: t('Install directory', '安装目录'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.home }', refresh: 600 }),
    def({ id: 'dsh-uptime', label: t('Uptime', '运行时长'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.uptime }', refresh: 60 }),
    def({ id: 'dsh-memory', label: t('Memory', '内存占用'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.memory }', refresh: 60 }),
    def({ id: 'dsh-node', label: t('Node version', 'Node 版本'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.node }', refresh: 600 }),
    def({ id: 'dsh-electron', label: t('Electron version', 'Electron 版本'), platform: 'dsh', script: 'async function (ctx) { return await ctx.system.electron }', refresh: 600 }),
  def({ id: 'ds-balance', label: t('DeepSeek balance', 'DeepSeek 余额'), platform: 'dsh', script: 'async function (ctx) { const result = await ctx.integration.dsh.balance(true); return ctx.util.format.currency(result.value, result.currency === "USD" ? "$" : "¥") }', refresh: 300 }),
  def({ id: 'dsh-ds-today-cost', label: t('Spend today', '今日消费'), platform: 'dsh', script: 'async function (ctx) { const result = await ctx.integration.dsh.usage("account", "today", "cost"); return ctx.util.format.currency(result.value, result.currency === "USD" ? "$" : "¥") }', refresh: 300 }),
  def({ id: 'dsh-ds-today-tokens', label: t('Tokens today', '今日 Tokens'), platform: 'dsh', script: 'async function (ctx) { const result = await ctx.integration.dsh.usage("account", "today", "tokens"); return ctx.util.format.compact(result.value) }', refresh: 300 }),
  def({ id: 'dsh-ds-harness-today-cost', label: t('Harness spend today', 'Harness Key 今日消费'), platform: 'dsh', script: 'async function (ctx) { const result = await ctx.integration.dsh.usage("dsh", "today", "cost"); return ctx.util.format.currency(result.value, result.currency === "USD" ? "$" : "¥") }', refresh: 300 }),
  def({ id: 'dsh-ds-harness-today-tokens', label: t('Harness tokens today', 'Harness Key 今日 Tokens'), platform: 'dsh', script: 'async function (ctx) { const result = await ctx.integration.dsh.usage("dsh", "today", "tokens"); return ctx.util.format.compact(result.value) }', refresh: 300 }),
  ]
}

/** @returns {Set<string>} */
export function catalogIds() {
  return new Set(catalogDefs('en').map(def => def.id))
}

/**
 * @param {{defs: Array<Record<string, any>>}} store
 * @param {string} locale
 */
export function mergedDefs(store, locale) {
  return [...catalogDefs(locale, store?.builtinColors, store?.builtinGaugeSizes), ...(store?.defs ?? [])]
}

/**
 * @param {import('./stores/metrics-store.ts').MetricsStore} store
 * @returns {string[]}
 */
export function pruneBuiltinCollisions(store) {
  const ids = catalogIds()
  const collisions = (store?.defs ?? []).filter(def => ids.has(def?.id))
  if (collisions.length === 0) return []
  for (const def of collisions) {
    const colorScript = def?.colorScript
    if (typeof colorScript === 'string' && colorScript.trim() !== '' && typeof store.setBuiltinColor === 'function') {
      store.setBuiltinColor(def.id, colorScript)
    }
  }
  return store.pruneDefs(collisions.map(def => def.id))
}

/**
 * Move stored DeepSeek balance definitions onto the built-in `ds-balance`
 * entry and remap card references to it. The built-in value script replaces
 * the stored one; a stored color function is kept as the built-in override.
 * Idempotent: no matching definition means no store or layout write.
 * @param {import('./stores/metrics-store.ts').MetricsStore} store
 * @param {import('./stores/layout-store.ts').LayoutStore} layout
 * @returns {{defs: string[], cards: string[]}}
 */
export function migrateBalanceDefinitions(store, layout) {
  if (store?.balanceMigrated === true) return { defs: [], cards: [] }
  const candidates = (store?.defs ?? []).filter(def => (
    def?.platform === 'dsh'
    && typeof def.script === 'string'
    && def.script.includes('ctx.integration.dsh.balance')
  ))
  if (candidates.length === 0) {
    if (typeof store?.markBalanceMigrated === 'function') store.markBalanceMigrated()
    return { defs: [], cards: [] }
  }
  const colorScript = candidates
    .map(def => def.colorScript)
    .find(value => typeof value === 'string' && value.trim() !== '')
  if (colorScript !== undefined
    && store?.builtinColors?.[LEGACY_BALANCE_ID] === undefined
    && typeof store.setBuiltinColor === 'function') {
    store.setBuiltinColor(LEGACY_BALANCE_ID, colorScript)
  }
  const ids = new Set(candidates.map(def => def.id))
  const removed = typeof store.pruneDefs === 'function' ? store.pruneDefs(ids) : []
  const cards = typeof layout?.mapCards === 'function' ? layout.mapCards(card => {
    let changed = false
    const rows = (card.rows ?? []).map(row => ({
      ...row,
      cells: (row.cells ?? []).map(cell => {
        if (!ids.has(cell?.metric)) return cell
        changed = true
        return { ...cell, metric: LEGACY_BALANCE_ID }
      }),
    }))
    return changed ? { ...card, rows } : card
  }) : []
  if (typeof store?.markBalanceMigrated === 'function') store.markBalanceMigrated()
  return { defs: removed, cards }
}
