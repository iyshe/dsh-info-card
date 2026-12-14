/** First-run user definitions, the seeded platforms and the default card. */

/** The seeded weather platform: one city parameter, empty means "locate by IP". */
export function seedWttrPlatform() {
  return {
    id: 'wttr',
    label: 'wttr',
    params: [
      { key: 'city', label: '城市（留空按 IP 定位）', type: 'text', value: '' },
    ],
  }
}

const WTTR_REQUEST = {
  kind: 'request',
  method: 'GET',
  url: 'https://wttr.in/{param:city}?format=j1',
  // wttr.in serves the j1 JSON body with `content-type: text/plain`.
  acceptTextJson: true,
}

/** @param {string} id @param {string} label @param {Record<string, string>} extract @param {string} [template] */
function weatherDef(id, label, extract, template = undefined) {
  return {
    id,
    label,
    platform: 'wttr',
    value: { ...WTTR_REQUEST },
    extract,
    format: template === undefined ? { kind: 'text' } : { kind: 'text', template },
    display: { type: 'text', options: {} },
    refresh: { intervalSec: 300 },
  }
}

/**
 * The seven preset weather items. Their ids are the retired built-in catalog
 * ids, so cards and `layout.json` keep referencing them without a rewrite.
 */
export function seedWeatherDefs() {
  return [
    weatherDef('weather-current-temp', '当前温度', { value: '$.current_condition[0].temp_C' }, '{value}°C'),
    weatherDef('weather-feels-like', '体感温度', { value: '$.current_condition[0].FeelsLikeC' }, '{value}°C'),
    weatherDef('weather-humidity', '湿度', { value: '$.current_condition[0].humidity' }, '{value}%'),
    weatherDef('weather-wind', '风', { value: '$.current_condition[0].windspeedKmph', limit: '$.current_condition[0].winddir16Point' }, '{value} km/h {limit}'),
    weatherDef('weather-condition', '天气状况', { value: '$.current_condition[0].weatherDesc[0].value' }),
    weatherDef('weather-today-range', '今日高低温', { value: '$.weather[0].maxtempC', limit: '$.weather[0].mintempC' }, '{limit}–{value}°C'),
    weatherDef('weather-tomorrow-range', '明日高低温', { value: '$.weather[1].maxtempC', limit: '$.weather[1].mintempC' }, '{limit}–{value}°C'),
  ]
}

export function seedDefs() {
  return [
    {
      id: 'ds-balance',
      label: 'DeepSeek 余额',
      platform: 'dsh',
      value: { kind: 'expression', expression: '$dshBalance(includeBonus: true)' },
      format: { kind: 'currency' },
      display: { type: 'text', options: {} },
    },
    ...seedWeatherDefs(),
  ]
}

/** A user platform so the built-in Ark items have somewhere to read from. */
export function seedPlatforms() {
  return [
    {
      id: 'ark',
      label: '火山方舟',
      params: [
        { key: 'region', label: '区域', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
        { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: '' },
        { key: 'secretAccessKey', label: 'SecretAccessKey', type: 'secret', ref: 'IC_ARK' },
      ],
    },
    seedWttrPlatform(),
  ]
}

export function seedCard() {
  return {
    id: 'card-default',
    zone: 'top-right',
    label: null,
    hidden: false,
    rows: [
      { cells: [{ metric: 'sys-clock' }] },
      { cells: [{ metric: 'ds-balance' }] },
      { cells: [{ metric: 'sys-ip' }] },
    ],
  }
}
