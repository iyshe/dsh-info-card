/** System adapter: live clock, public IP and local host fields. */
import { hostname } from 'node:os'
import { finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank } from '../metric-result.ts'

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
      fields: [{ id: 'mode', label: { en: 'Mode', zh: '模式' }, type: 'select', options: ['time', 'date', 'weekday'] }],
    },
    {
      id: 'public-ip',
      label: { en: 'Public IP', zh: '公网 IP' },
      capability: 'local',
      status: 'ready',
      fields: [],
    },
    {
      id: 'host',
      label: { en: 'Host', zh: '主机' },
      capability: 'local',
      status: 'ready',
      fields: [{ id: 'field', label: { en: 'Field', zh: '字段' }, type: 'select', options: ['hostname', 'platform', 'arch', 'timezone', 'homedir'] }],
    },
  ],
  sourceKey(def) {
    return `system:${def.interface}:${def.fields?.mode ?? ''}:${def.fields?.field ?? ''}`
  },
  async read(defs, env, signal) {
    const at = Date.now()
    const map = new Map()
    for (const def of defs) {
      if (def.interface === 'clock') {
        const mode = def.fields?.mode ?? 'time'
        const shaped = finalizeMetric({ ...def, format: { ...def.format, live: mode } }, { value: at }, at)
        map.set(def.id, shaped)
        continue
      }
      if (def.interface === 'public-ip') {
        try {
          const raw = await safeFetchJson({
            url: 'https://api.ipify.org?format=json',
            timeoutMs: env.fetchPolicy?.timeoutMs,
            maxBytes: 4096,
            allowHttp: env.fetchPolicy?.allowHttp,
            signal,
          })
          const ip = raw !== null && typeof raw === 'object' && typeof raw.ip === 'string' ? raw.ip : undefined
          if (ip === undefined) {
            map.set(def.id, blank(def, 'error', at, { error: { code: 'invalid-ip-response', message: 'IP lookup returned no address' } }))
          } else {
            map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value: ip }, at))
          }
        } catch (error) {
          map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'ip-lookup-failed', message: error.message ?? 'IP lookup failed' } }))
        }
        continue
      }
      const field = def.fields?.field ?? 'hostname'
      const value = field === 'platform' ? process.platform
        : field === 'arch' ? process.arch
          : field === 'timezone' ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : field === 'homedir' ? (process.env.USERPROFILE ?? process.env.HOME ?? '')
              : hostname()
      map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value }, at))
    }
    return map
  },
}