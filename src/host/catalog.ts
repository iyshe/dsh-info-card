/**
 * Built-in metadata catalog.
 *
 * These definitions are supplied by code and never persisted: a fresh install,
 * an emptied data directory and an upgraded install all see the same entries.
 * They use the expression language, never requests.
 */
import { localize } from './presets/index.ts'

const RESERVED_ID = /^(sys|dsh|weather)-/
const TEXT = { type: 'text', options: {} }

/** @param {string} id @returns {boolean} */
export function isReservedId(id) {
  return typeof id === 'string' && RESERVED_ID.test(id)
}

/** @param {string} [locale] */
function picker(locale) {
  return { t: (en, zh) => localize({ en, zh }, locale ?? 'en') }
}

/** @param {string} [locale] */
export function catalogDefs(locale = 'en') {
  const { t } = picker(locale)
  const def = input => ({
    platform: input.platform,
    value: { kind: 'expression', expression: input.expression },
    format: input.format ?? { kind: 'text' },
    display: input.display ?? TEXT,
    ...(input.refresh === undefined ? {} : { refresh: { intervalSec: input.refresh } }),
    locked: true,
    id: input.id,
    label: input.label,
  })

  return [
    def({ id: 'sys-clock', label: t('Time', '时间'), platform: 'system', expression: '$now()', format: { kind: 'text', live: 'time' } }),
    def({ id: 'sys-date', label: t('Date', '日期'), platform: 'system', expression: '$now()', format: { kind: 'text', live: 'date' } }),
    def({ id: 'sys-weekday', label: t('Weekday', '星期'), platform: 'system', expression: '$now()', format: { kind: 'text', live: 'weekday' } }),
    def({ id: 'sys-ip', label: t('Public IP', '公网 IP'), platform: 'system', expression: '$system.ip', refresh: 300 }),
    def({ id: 'sys-hostname', label: t('Hostname', '主机名'), platform: 'system', expression: '$system.hostname', refresh: 300 }),
    def({ id: 'sys-local-ip', label: t('Local IP', '本地 IP'), platform: 'system', expression: '$system.localIp', refresh: 300 }),
    def({ id: 'sys-os', label: t('System', '系统'), platform: 'system', expression: '$system.os', refresh: 300 }),
    def({ id: 'sys-timezone', label: t('Timezone', '时区'), platform: 'system', expression: '$system.timezone', refresh: 300 }),
    def({ id: 'sys-location', label: t('Location', '位置'), platform: 'system', expression: '$system.location', refresh: 3600 }),

    def({ id: 'dsh-version', label: t('DSH version', 'DSH 版本'), platform: 'dsh', expression: '$hostInfo(field: "version")', refresh: 600 }),
    def({ id: 'dsh-profile', label: t('Runtime profile', '运行 profile'), platform: 'dsh', expression: '$hostInfo(field: "profile")', refresh: 600 }),
    def({ id: 'dsh-home', label: t('Install directory', '安装目录'), platform: 'dsh', expression: '$hostInfo(field: "home")', refresh: 600 }),
    def({ id: 'dsh-uptime', label: t('Uptime', '运行时长'), platform: 'dsh', expression: '$hostInfo(field: "uptime")', refresh: 60 }),
    def({ id: 'dsh-memory', label: t('Memory', '内存占用'), platform: 'dsh', expression: '$hostInfo(field: "memory")', refresh: 60 }),
    def({ id: 'dsh-node', label: t('Node version', 'Node 版本'), platform: 'dsh', expression: '$hostInfo(field: "node")', refresh: 600 }),
    def({ id: 'dsh-electron', label: t('Electron version', 'Electron 版本'), platform: 'dsh', expression: '$hostInfo(field: "electron")', refresh: 600 }),
    def({ id: 'dsh-ds-today-cost', label: t('Spend today', '今日消费'), platform: 'dsh', expression: '$dshUsage(scope: "account", window: "today", metric: "cost")', format: { kind: 'currency' }, refresh: 300 }),
    def({ id: 'dsh-ds-today-tokens', label: t('Tokens today', '今日 Tokens'), platform: 'dsh', expression: '$dshUsage(scope: "account", window: "today", metric: "tokens")', format: { kind: 'tokens' }, refresh: 300 }),
    def({ id: 'dsh-ds-harness-today-cost', label: t('Harness spend today', 'Harness Key 今日消费'), platform: 'dsh', expression: '$dshUsage(scope: "dsh", window: "today", metric: "cost")', format: { kind: 'currency' }, refresh: 300 }),
    def({ id: 'dsh-ds-harness-today-tokens', label: t('Harness tokens today', 'Harness Key 今日 Tokens'), platform: 'dsh', expression: '$dshUsage(scope: "dsh", window: "today", metric: "tokens")', format: { kind: 'tokens' }, refresh: 300 }),

    def({ id: 'weather-current-temp', label: t('Current temperature', '当前温度'), platform: 'weather', expression: '$weather(city: "auto", metric: "current-temp")', refresh: 300 }),
    def({ id: 'weather-feels-like', label: t('Feels like', '体感温度'), platform: 'weather', expression: '$weather(city: "auto", metric: "feels-like")', refresh: 300 }),
    def({ id: 'weather-humidity', label: t('Humidity', '湿度'), platform: 'weather', expression: '$weather(city: "auto", metric: "humidity")', refresh: 300 }),
    def({ id: 'weather-wind', label: t('Wind', '风'), platform: 'weather', expression: '$weather(city: "auto", metric: "wind")', refresh: 300 }),
    def({ id: 'weather-condition', label: t('Condition', '天气状况'), platform: 'weather', expression: '$weather(city: "auto", metric: "condition")', refresh: 300 }),
    def({ id: 'weather-today-range', label: t('Today high & low', '今日高低温'), platform: 'weather', expression: '$weather(city: "auto", metric: "today-range")', refresh: 300 }),
    def({ id: 'weather-tomorrow-range', label: t('Tomorrow high & low', '明日高低温'), platform: 'weather', expression: '$weather(city: "auto", metric: "tomorrow-range")', refresh: 300 }),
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
  return [...catalogDefs(locale), ...(store?.defs ?? [])]
}

/**
 * @param {import('./stores/metrics-store.ts').MetricsStore} store
 * @returns {string[]}
 */
export function pruneBuiltinCollisions(store) {
  const ids = catalogIds()
  const present = (store?.defs ?? []).filter(def => ids.has(def?.id)).map(def => def.id)
  if (present.length === 0) return []
  return store.pruneDefs(present)
}
