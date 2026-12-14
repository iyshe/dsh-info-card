/** System adapter: live clock, public IP and local host fields. */
import { hostname, networkInterfaces } from 'node:os'
import { finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank } from '../metric-result.ts'

/** @param {unknown} family @returns {boolean} whether an interface reports IPv4. */
function isIpv4Family(family) {
  return family === 'IPv4' || family === 4
}

/** Friendly platform name for the System metadata item. */
export function osName() {
  if (process.platform === 'win32') return 'Windows'
  if (process.platform === 'darwin') return 'macOS'
  if (process.platform === 'linux') return 'Linux'
  return process.platform
}

/**
 * First non-loopback IPv4 address, so a container or multi-homed host does not
 * surface a loopback address.
 * @param {Record<string, Array<{address: string, family: string|number, internal: boolean}>>} [interfaces]
 * @returns {string|undefined}
 */
export function firstLocalIpv4(interfaces = networkInterfaces()) {
  for (const entries of Object.values(interfaces ?? {})) {
    for (const entry of entries ?? []) {
      if (entry.internal !== true && isIpv4Family(entry.family)) return entry.address
    }
  }
  return undefined
}

/** Ordered public-IP providers: the first one that answers wins. */
const PUBLIC_IP_PROVIDERS = [
  'https://api64.ipify.org?format=json',
  'https://ipinfo.io/json',
  'https://api.ipify.org?format=json',
]

/** Ordered city-level geolocation providers: the first city wins. */
const LOCATION_PROVIDERS = [
  'https://ipinfo.io/json',
  'https://ipwho.is/',
]

/**
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ip?: string, error?: {code: string, message: string}}>}
 */
async function lookupPublicIp(env, signal) {
  let lastError
  for (const url of PUBLIC_IP_PROVIDERS) {
    try {
      const raw = await safeFetchJson({
        url,
        timeoutMs: env.fetchPolicy?.timeoutMs,
        maxBytes: 4096,
        allowHttp: env.fetchPolicy?.allowHttp,
        signal,
        fetchImpl: env.fetchImpl,
        lookupImpl: env.lookupImpl,
      })
      const ip = raw !== null && typeof raw === 'object' && typeof raw.ip === 'string' ? raw.ip.trim() : undefined
      if (ip !== undefined && ip !== '') return { ip }
      lastError = { code: 'invalid-ip-response', message: 'IP lookup returned no address' }
    } catch (error) {
      lastError = { code: error.code ?? 'ip-lookup-failed', message: error.message ?? 'IP lookup failed' }
    }
  }
  return { error: lastError ?? { code: 'ip-lookup-failed', message: 'IP lookup failed' } }
}

/**
 * The city the public IP resolves to. Providers answer with a `city` field;
 * anything else counts as a failed attempt so the next provider is tried.
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 * @returns {Promise<{city?: string, error?: {code: string, message: string}}>}
 */
async function lookupLocation(env, signal) {
  let lastError
  for (const url of LOCATION_PROVIDERS) {
    try {
      const raw = await safeFetchJson({
        url,
        timeoutMs: env.fetchPolicy?.timeoutMs,
        maxBytes: 4096,
        allowHttp: env.fetchPolicy?.allowHttp,
        signal,
        fetchImpl: env.fetchImpl,
        lookupImpl: env.lookupImpl,
      })
      const city = raw !== null && typeof raw === 'object' && typeof raw.city === 'string' ? raw.city.trim() : ''
      if (city !== '') return { city }
      lastError = { code: 'invalid-location-response', message: 'location lookup returned no city' }
    } catch (error) {
      lastError = { code: error.code ?? 'location-lookup-failed', message: error.message ?? 'location lookup failed' }
    }
  }
  return { error: lastError ?? { code: 'location-lookup-failed', message: 'location lookup failed' } }
}

/** @type {import('./types.ts').Preset} */
export const system = {
  id: 'system',
  label: { en: 'System', zh: '系统' },
  status: 'ready',
  builtin: true,
  statusHook: () => 'no-credentials',
  interfaces: [
    {
      id: 'clock',
      label: { en: 'Clock', zh: '时间' },
      capability: 'local',
      status: 'ready',
      shaped: true,
      fields: [{
        id: 'mode',
        label: { en: 'Mode', zh: '模式' },
        type: 'select',
        options: ['time', 'date', 'weekday'],
        optionLabels: {
          time: { en: 'Time', zh: '时间' },
          date: { en: 'Date', zh: '日期' },
          weekday: { en: 'Weekday', zh: '星期' },
        },
      }],
    },
    {
      id: 'public-ip',
      label: { en: 'Public IP', zh: '公网 IP' },
      capability: 'local',
      status: 'ready',
      shaped: true,
      fields: [],
    },
    {
      id: 'host',
      label: { en: 'Host', zh: '主机' },
      capability: 'local',
      status: 'ready',
      shaped: true,
      fields: [{
        id: 'field',
        label: { en: 'Field', zh: '字段' },
        type: 'select',
        options: ['hostname', 'platform', 'os', 'arch', 'timezone', 'homedir', 'localIp'],
        optionLabels: {
          hostname: { en: 'Hostname', zh: '主机名' },
          platform: { en: 'Platform', zh: '平台' },
          os: { en: 'System', zh: '系统' },
          arch: { en: 'Architecture', zh: '架构' },
          timezone: { en: 'Timezone', zh: '时区' },
          homedir: { en: 'Home directory', zh: '主目录' },
          localIp: { en: 'Local IP', zh: '本地 IP' },
        },
      }],
    },
    {
      id: 'location',
      label: { en: 'Location', zh: '位置' },
      capability: 'local',
      status: 'ready',
      shaped: true,
      fields: [],
    },
  ],
  sourceKey(def) {
    if (def.interface === 'location') return 'system:location'
    return `system:${def.interface}:${def.fields?.mode ?? ''}:${def.fields?.field ?? ''}`
  },
  async read(defs, env, signal) {
    const at = Date.now()
    const map = new Map()
    let publicIp
    let location
    for (const def of defs) {
      if (def.interface === 'clock') {
        const mode = def.fields?.mode ?? 'time'
        const liveMetric = finalizeMetric({ ...def, format: { ...def.format, live: mode } }, { value: at }, at)
        map.set(def.id, liveMetric)
        continue
      }
      if (def.interface === 'public-ip') {
        // One lookup per group, not per definition: several public-IP items share it.
        if (publicIp === undefined) publicIp = await lookupPublicIp(env, signal)
        if (publicIp.ip === undefined) {
          map.set(def.id, blank(def, 'error', at, { error: publicIp.error }))
        } else {
          map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value: publicIp.ip }, at))
        }
        continue
      }
      if (def.interface === 'location') {
        // One lookup per group, not per definition: every location item shares it.
        if (location === undefined) location = await lookupLocation(env, signal)
        if (location.city === undefined) {
          map.set(def.id, blank(def, 'error', at, { error: location.error }))
        } else {
          map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value: location.city }, at))
        }
        continue
      }
      const field = def.fields?.field ?? 'hostname'
      if (field === 'localIp') {
        const address = firstLocalIpv4(env.networkInterfaces ?? networkInterfaces())
        map.set(def.id, address === undefined
          ? blank(def, 'error', at, { error: { code: 'no-local-address', message: 'no non-loopback IPv4 address' } })
          : finalizeMetric({ ...def, format: { kind: 'text' } }, { value: address }, at))
        continue
      }
      const value = field === 'platform' ? process.platform
        : field === 'os' ? osName()
          : field === 'arch' ? process.arch
            : field === 'timezone' ? Intl.DateTimeFormat().resolvedOptions().timeZone
              : field === 'homedir' ? (process.env.USERPROFILE ?? process.env.HOME ?? '')
                : hostname()
      map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value }, at))
    }
    return map
  },
}
