/** wttr.in weather adapter: one request per city feeds every semantic field. */
import { finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank } from '../metric-result.ts'

const ENDPOINT = 'https://wttr.in'

const CITY_FIELD = { id: 'city', label: { en: 'City', zh: '城市' }, type: 'text' }

/** @param {Record<string, any>} def @returns {string} */
function cityOf(def) {
  const value = def?.fields?.city
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * @param {string} id
 * @param {string} en
 * @param {string} zh
 * @returns {import('./types.ts').PresetInterface}
 */
function weatherInterface(id, en, zh) {
  return {
    id,
    label: { en, zh },
    capability: 'weather',
    status: 'ready',
    shaped: true,
    fields: [CITY_FIELD],
  }
}

/** @param {unknown} value @returns {string|undefined} */
function textOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return undefined
}

/** @param {Record<string, any>|undefined} day @returns {string|undefined} */
function rangeOf(day) {
  const low = textOf(day?.mintempC)
  const high = textOf(day?.maxtempC)
  if (low === undefined || high === undefined) return undefined
  return `${low}–${high}°C`
}

/**
 * @param {string} interfaceId
 * @param {Record<string, any>} current
 * @param {Array<Record<string, any>>} days
 * @returns {string|undefined}
 */
function valueFor(interfaceId, current, days) {
  if (interfaceId === 'current-temp') {
    const value = textOf(current.temp_C)
    return value === undefined ? undefined : `${value}°C`
  }
  if (interfaceId === 'feels-like') {
    const value = textOf(current.FeelsLikeC)
    return value === undefined ? undefined : `${value}°C`
  }
  if (interfaceId === 'humidity') {
    const value = textOf(current.humidity)
    return value === undefined ? undefined : `${value}%`
  }
  if (interfaceId === 'wind') {
    const speed = textOf(current.windspeedKmph)
    const direction = textOf(current.winddir16Point)
    if (speed === undefined) return undefined
    return direction === undefined ? `${speed} km/h` : `${speed} km/h ${direction}`
  }
  if (interfaceId === 'condition') {
    const desc = current.weatherDesc
    const value = Array.isArray(desc) ? textOf(desc[0]?.value) : undefined
    return value
  }
  if (interfaceId === 'today-range') return rangeOf(days[0])
  if (interfaceId === 'tomorrow-range') return rangeOf(days[1])
  return undefined
}

/** @type {import('./types.ts').Preset} */
export const wttr = {
  id: 'wttr',
  label: { en: 'wttr.in Weather', zh: 'wttr.in 天气' },
  status: 'ready',
  builtin: true,
  statusHook: () => 'no-credentials',
  interfaces: [
    weatherInterface('current-temp', 'Current temperature', '当前温度'),
    weatherInterface('feels-like', 'Feels like', '体感温度'),
    weatherInterface('humidity', 'Humidity', '湿度'),
    weatherInterface('wind', 'Wind', '风'),
    weatherInterface('condition', 'Condition', '天气状况'),
    weatherInterface('today-range', 'Today high & low', '今日高低温'),
    weatherInterface('tomorrow-range', 'Tomorrow high & low', '明日高低温'),
  ],
  sourceKey(def) {
    return `wttr:${cityOf(def).toLowerCase()}`
  },
  async read(defs, env, signal) {
    const at = Date.now()
    const map = new Map()
    const byCity = new Map()
    for (const def of defs) {
      const city = cityOf(def)
      if (city === '') {
        map.set(def.id, blank(def, 'unconfigured', at, { reason: 'missing-city' }))
        continue
      }
      const key = city.toLowerCase()
      if (!byCity.has(key)) byCity.set(key, { city, defs: [] })
      byCity.get(key).defs.push(def)
    }

    for (const { city, defs: group } of byCity.values()) {
      const url = `${ENDPOINT}/${encodeURIComponent(city)}?format=j1`
      let raw
      try {
        raw = await safeFetchJson({
          url,
          timeoutMs: env.fetchPolicy?.timeoutMs,
          maxBytes: env.fetchPolicy?.maxResponseBytes,
          allowHttp: env.fetchPolicy?.allowHttp,
          // wttr.in serves its JSON with `text/plain`; the guard's media-type
          // check still protects every other platform.
          allowTextJson: true,
          signal,
          fetchImpl: env.fetchImpl,
          lookupImpl: env.lookupImpl,
        })
      } catch (error) {
        for (const def of group) {
          map.set(def.id, blank(def, 'error', at, {
            error: { code: error.code ?? 'weather-failed', message: error.message ?? 'weather lookup failed' },
          }))
        }
        continue
      }

      const current = Array.isArray(raw?.current_condition) ? raw.current_condition[0] : undefined
      const days = Array.isArray(raw?.weather) ? raw.weather : []
      for (const def of group) {
        const value = current === undefined ? undefined : valueFor(def.interface, current, days)
        if (value === undefined) {
          map.set(def.id, blank(def, 'error', at, {
            error: { code: 'invalid-weather-response', message: `no value for ${String(def.interface)}` },
          }))
          continue
        }
        map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value }, at))
      }
    }
    return map
  },
}
