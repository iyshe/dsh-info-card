/** Built-in platform namespaces and the registry that materializes user platforms. */
import { createPlatformRuntime } from './runtime.ts'
import { FUNCTION_IDS, SIGNER_IDS, functionSpec } from '../core/functions.ts'

/** @param {string | {en: string, zh: string}} label @param {string} [locale] */
export function localize(label, locale = 'en') {
  if (label === null || label === undefined) return ''
  if (typeof label === 'string') return label
  return String(locale ?? '').toLowerCase().startsWith('zh') ? label.zh : label.en
}

/**
 * Code-provided namespaces. Their parameter sets are fixed; the values are
 * expressions over whitelisted functions.
 * @type {import('./types.ts').Platform[]}
 */
export const BUILTIN_PLATFORMS = [
  {
    id: 'system',
    label: { en: 'System', zh: '系统' },
    builtin: true,
    params: [
      { key: 'ip', label: { en: 'Public IP', zh: '公网 IP' }, type: 'expression', expression: '$getIp()' },
      { key: 'location', label: { en: 'Location', zh: '位置' }, type: 'expression', expression: '$ipToLocation()' },
      { key: 'hostname', label: { en: 'Hostname', zh: '主机名' }, type: 'expression', expression: '$hostInfo(field: "hostname")' },
      { key: 'localIp', label: { en: 'Local IP', zh: '本地 IP' }, type: 'expression', expression: '$hostInfo(field: "localIp")' },
      { key: 'os', label: { en: 'System', zh: '系统' }, type: 'expression', expression: '$hostInfo(field: "os")' },
      { key: 'timezone', label: { en: 'Timezone', zh: '时区' }, type: 'expression', expression: '$hostInfo(field: "timezone")' },
    ],
  },
  {
    id: 'dsh',
    label: { en: 'DeepSeek Harness', zh: 'DeepSeek Harness' },
    builtin: true,
    params: [],
  },
  {
    id: 'weather',
    label: { en: 'Weather', zh: '天气' },
    builtin: true,
    params: [],
  },
]

/**
 * @param {Array<Record<string, any>>} platforms - stored user platforms.
 * @returns {Array<import('./types.ts').PlatformRuntime>}
 */
export function createPresets(platforms = []) {
  const builtinIds = new Set(BUILTIN_PLATFORMS.map(platform => platform.id))
  const user = (platforms ?? [])
    .filter(platform => platform !== null && typeof platform === 'object' && !builtinIds.has(platform.id))
    .map(platform => createPlatformRuntime({
      id: String(platform.id),
      label: typeof platform.label === 'string' ? platform.label : String(platform.id),
      builtin: false,
      params: Array.isArray(platform.params) ? platform.params : [],
    }))
  return [
    ...BUILTIN_PLATFORMS.map(platform => createPlatformRuntime(platform)),
    ...user,
  ]
}

/**
 * Editor and validation projection: localized text and static metadata only,
 * never secret values (secret params carry only their reference).
 * @param {Array<import('./types.ts').PlatformRuntime>} presets
 * @param {string} [locale]
 */
export function presetCatalog(presets, locale = 'en') {
  return presets.map(preset => ({
    id: preset.id,
    label: localize(preset.label, locale),
    builtin: preset.builtin === true,
    params: (preset.params ?? []).map(param => ({
      key: param.key,
      label: localize(param.label, locale),
      type: param.type,
      value: param.type === 'secret' ? undefined : param.value,
      options: param.options,
      ref: param.ref,
      env: param.env,
      expression: param.expression,
      help: param.help === undefined ? undefined : localize(param.help, locale),
      editable: preset.builtin !== true || param.editable === true,
    })),
  }))
}

/**
 * Functions the editor offers for expressions, with typed inputs and output.
 * @param {string} [locale]
 */
export function functionCatalog(locale = 'en') {
  return FUNCTION_IDS.map(id => functionSpec(id)).filter(Boolean).map(spec => ({
    id: spec.id,
    kind: spec.kind,
    volatile: spec.volatile === true,
    label: localize(spec.label, locale),
    inputs: (spec.inputs ?? []).map(param => ({
      name: param.name,
      label: localize(param.label, locale),
      type: param.type,
      options: param.options,
      required: param.required === true,
      default: param.default,
      rest: param.rest === true,
      help: param.help === undefined ? undefined : localize(param.help, locale),
    })),
    output: spec.output ?? { type: 'any' },
  }))
}

/** @param {string} [locale] */
export function signerCatalog(locale = 'en') {
  const zh = String(locale ?? '').toLowerCase().startsWith('zh')
  const labels = {
    'volc-v4': { en: 'Volcengine V4', zh: '火山引擎 V4' },
    'aws-v4': { en: 'AWS Signature V4', zh: 'AWS 签名 V4' },
    'hmac-auth': { en: 'HMAC header', zh: 'HMAC 请求头' },
    basic: { en: 'Basic', zh: 'Basic' },
  }
  return SIGNER_IDS.map(id => ({
    id,
    label: zh ? labels[id]?.zh ?? id : labels[id]?.en ?? id,
    roles: id === 'hmac-auth' || id === 'basic' ? ['sk'] : ['ak', 'sk'],
  }))
}
