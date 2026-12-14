/**
 * Built-in metadata catalog.
 *
 * These definitions are supplied by code and never persisted: a fresh install,
 * an emptied data directory and an upgraded install all see the same entries.
 * Because they never enter `metrics.json`, they cannot be edited or deleted, and
 * they do not count against the user's own definitions.
 */

const RESERVED_ID = /^(sys|dsh)-/

const TEXT = { type: 'text', options: {} }

/**
 * @param {string} id
 * @returns {boolean} whether an id belongs to the built-in namespace.
 */
export function isReservedId(id) {
  return typeof id === 'string' && RESERVED_ID.test(id)
}

/** @param {string} locale @returns {(en: string, zh: string) => string} */
function picker(locale) {
  const zh = String(locale ?? '').toLowerCase().startsWith('zh')
  return (en, zhText) => zh ? zhText : en
}

/**
 * One catalog entry: the same shape as a stored definition plus `locked`.
 * Live entries carry no refresh interval because the client renders them.
 * @param {{id: string, label: string, preset: string, interface: string, fields?: Record<string, unknown>, live?: string, intervalSec?: number, format?: Record<string, any>, display?: Record<string, any>, extract?: Record<string, any>}} input
 */
function define(input) {
  const { id, label, preset, interface: interfaceId, fields = {}, live, intervalSec, format, display, extract } = input
  return {
    id,
    label,
    preset,
    interface: interfaceId,
    fields,
    format: format ?? (live === undefined ? { kind: 'text' } : { kind: 'text', live }),
    display: display ?? TEXT,
    extract: extract ?? { value: '$' },
    locked: true,
    ...(intervalSec === undefined ? {} : { refresh: { intervalSec } }),
  }
}

/**
 * The built-in definitions, labelled for one UI locale.
 * @param {string} [locale]
 */
export function catalogDefs(locale = 'en') {
  const l = picker(locale)
  return [
    define({ id: 'sys-clock', label: l('Time', '时间'), preset: 'system', interface: 'clock', fields: { mode: 'time' }, live: 'time' }),
    define({ id: 'sys-date', label: l('Date', '日期'), preset: 'system', interface: 'clock', fields: { mode: 'date' }, live: 'date' }),
    define({ id: 'sys-weekday', label: l('Weekday', '星期'), preset: 'system', interface: 'clock', fields: { mode: 'weekday' }, live: 'weekday' }),
    define({ id: 'sys-ip', label: l('Public IP', '公网 IP'), preset: 'system', interface: 'public-ip', intervalSec: 300 }),
    define({ id: 'sys-hostname', label: l('Hostname', '主机名'), preset: 'system', interface: 'host', fields: { field: 'hostname' }, intervalSec: 300 }),
    define({ id: 'sys-local-ip', label: l('Local IP', '本地 IP'), preset: 'system', interface: 'host', fields: { field: 'localIp' }, intervalSec: 300 }),
    define({ id: 'sys-os', label: l('System', '系统'), preset: 'system', interface: 'host', fields: { field: 'os' }, intervalSec: 300 }),
    define({ id: 'sys-timezone', label: l('Timezone', '时区'), preset: 'system', interface: 'host', fields: { field: 'timezone' }, intervalSec: 300 }),
    define({ id: 'sys-location', label: l('Location', '位置'), preset: 'system', interface: 'location', intervalSec: 3600 }),
    define({ id: 'dsh-version', label: l('DSH version', 'DSH 版本'), preset: 'dsh', interface: 'info', fields: { field: 'version' }, intervalSec: 600 }),
    define({ id: 'dsh-profile', label: l('Runtime profile', '运行 profile'), preset: 'dsh', interface: 'info', fields: { field: 'profile' }, intervalSec: 600 }),
    define({ id: 'dsh-home', label: l('Install directory', '安装目录'), preset: 'dsh', interface: 'info', fields: { field: 'home' }, intervalSec: 600 }),
    define({ id: 'dsh-uptime', label: l('Uptime', '运行时长'), preset: 'dsh', interface: 'info', fields: { field: 'uptime' }, intervalSec: 60 }),
    define({ id: 'dsh-memory', label: l('Memory', '内存占用'), preset: 'dsh', interface: 'info', fields: { field: 'memory' }, intervalSec: 60 }),
    define({ id: 'dsh-node', label: l('Node version', 'Node 版本'), preset: 'dsh', interface: 'info', fields: { field: 'node' }, intervalSec: 600 }),
    define({ id: 'dsh-electron', label: l('Electron version', 'Electron 版本'), preset: 'dsh', interface: 'info', fields: { field: 'electron' }, intervalSec: 600 }),
    define({
      id: 'dsh-ds-today-cost',
      label: l('Spend today', '今日消费'),
      preset: 'dsh',
      interface: 'usage',
      fields: { scope: 'account', window: 'today', metric: 'cost' },
      format: { kind: 'currency' },
      intervalSec: 300,
    }),
    define({
      id: 'dsh-ds-today-tokens',
      label: l('Tokens today', '今日 Tokens'),
      preset: 'dsh',
      interface: 'usage',
      fields: { scope: 'account', window: 'today', metric: 'tokens' },
      format: { kind: 'tokens' },
      intervalSec: 300,
    }),
    define({
      id: 'dsh-ds-harness-today-cost',
      label: l('Harness spend today', 'Harness Key 今日消费'),
      preset: 'dsh',
      interface: 'usage',
      fields: { scope: 'dsh', window: 'today', metric: 'cost' },
      format: { kind: 'currency' },
      intervalSec: 300,
    }),
    define({
      id: 'dsh-ds-harness-today-tokens',
      label: l('Harness tokens today', 'Harness Key 今日 Tokens'),
      preset: 'dsh',
      interface: 'usage',
      fields: { scope: 'dsh', window: 'today', metric: 'tokens' },
      format: { kind: 'tokens' },
      intervalSec: 300,
    }),
  ]
}

/** @returns {Set<string>} every built-in id. */
export function catalogIds() {
  return new Set(catalogDefs('en').map(def => def.id))
}

/**
 * User definitions plus the built-in catalog, in display order: the built-in
 * group first, then the user's own items.
 * @param {{defs: Array<Record<string, any>>}} store
 * @param {string} locale
 */
export function mergedDefs(store, locale) {
  return [...catalogDefs(locale), ...(store?.defs ?? [])]
}

/**
 * Remove stored definitions whose id collides with a built-in entry.
 *
 * Runs once at startup and is idempotent: with no collision it does not write.
 * Cards keep referencing the same ids, which now resolve to the built-in entry.
 * @param {import('./stores/metrics-store.ts').MetricsStore} store
 * @returns {string[]} removed ids.
 */
export function pruneBuiltinCollisions(store) {
  const ids = catalogIds()
  const present = (store?.defs ?? []).filter(def => ids.has(def?.id)).map(def => def.id)
  if (present.length === 0) return []
  return store.pruneDefs(present)
}
