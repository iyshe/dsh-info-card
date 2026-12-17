/** Pure platform/parameter draft helpers shared by the platform and metadata dialogs. */
import { DEFAULT_PARAM_SCRIPT } from './script-defaults.ts';

export function localized(value, active) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return value[active.startsWith('zh') ? 'zh' : 'en'] ?? value.en ?? ''
  return String(value)
}

const SOURCE_LABELS = {
  script: { zh: '函数', en: 'Function' },
}

/** Localized "platform · value kind" source label for one metadata definition. */
export function metadataSourceOf(def, platforms, active) {
  const platform = (platforms ?? []).find(entry => entry.id === def.platform)
  const platformLabel = localized(platform?.label, active) || def.platform
  return `${platformLabel} · ${localized(SOURCE_LABELS.script, active)}`
}

/** DSH credential refs allow letters, digits and underscores; platform ids may carry hyphens. */
export function secretRefFor(id) {
  return secretRefForPattern('IC_{id}', id)
}

/** @param {string|undefined} pattern @param {string} id */
export function secretRefForPattern(pattern, id) {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  const template = typeof pattern === 'string' && pattern !== '' ? pattern : 'IC_{id}'
  return template.replace('{id}', cleaned).slice(0, 64)
}

/** Distinct reference for one secret parameter inside a platform. */
export function secretRefForParam(platformId, key) {
  const base = String(platformId ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  const suffix = String(key ?? '').replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()
  return `IC_${base}_${suffix}`.slice(0, 64)
}

const REFERENCE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function validSecretRef(ref) {
  return typeof ref === 'string' && REFERENCE.test(ref)
}

export const PARAM_TYPES = ['text', 'boolean', 'select', 'secret', 'env', 'script']

export function defaultParam(type = 'text') {
  return {
    key: '',
    label: '',
    type,
    value: type === 'boolean' ? false : '',
    optionsText: '',
    ref: '',
    env: '',
    script: type === 'script' ? DEFAULT_PARAM_SCRIPT : '',
  }
}

export function paramDraftOf(param) {
  return {
    key: typeof param?.key === 'string' ? param.key : '',
    label: localized(param?.label, 'en') || '',
    type: PARAM_TYPES.includes(param?.type) ? param.type : 'text',
    value: param?.type === 'boolean' ? param.value === true : typeof param?.value === 'string' ? param.value : '',
    optionsText: Array.isArray(param?.options) ? param.options.join(', ') : '',
    ref: typeof param?.ref === 'string' ? param.ref : '',
    env: typeof param?.env === 'string' ? param.env : '',
    script: typeof param?.script === 'string' ? param.script : '',
  }
}

/** @param {string} [id] */
export function newPlatformDraft(id = undefined) {
  return {
    id: typeof id === 'string' && id !== '' ? id : `p${Date.now().toString(36).slice(-6)}`,
    label: '',
    params: [],
  }
}

const PLATFORM_ID = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * First available platform id, keeping the template's suggestion when it is
 * free and otherwise appending -2, -3, ... within the 32-character id limit.
 * @param {string} base @param {Iterable<string> | Set<string>} [used]
 */
export function availablePlatformId(base, used = []) {
  const taken = used instanceof Set ? used : new Set(used ?? [])
  const original = typeof base === 'string' ? base : ''
  if (PLATFORM_ID.test(original) && !taken.has(original)) return original
  let root = original.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^[^a-z0-9]+/, '')
  if (root === '') root = 'platform'
  root = root.slice(0, 32)
  if (!taken.has(root)) return root
  for (let index = 2; ; index += 1) {
    const suffix = `-${index}`
    const candidate = `${root.slice(0, 32 - suffix.length)}${suffix}`
    if (!taken.has(candidate)) return candidate
  }
}

export function platformDraftOf(platform, active) {
  if (platform === null || platform === undefined) return newPlatformDraft()
  return {
    id: platform.id,
    label: localized(platform.label, active),
    params: (platform.params ?? []).map(paramDraftOf),
  }
}

/** Build an editable platform draft from a built-in template catalog entry. */
export function templateDraftOf(template, usedIds = undefined) {
  const platform = template?.platform ?? {}
  const suggested = typeof platform.id === 'string' && platform.id !== '' ? platform.id : String(template?.id ?? '')
  const id = usedIds === undefined ? suggested : availablePlatformId(suggested, usedIds)
  const label = typeof platform.label === 'string' && platform.label !== ''
    ? platform.label
    : typeof template?.label === 'string' ? template.label : ''
  return {
    id,
    label,
    params: Array.isArray(platform.params) ? platform.params.map(paramDraftOf) : [],
  }
}

/** @param {Record<string, any>} draft @param {string} platformId */
export function paramPayloadOf(draft, platformId) {
  const key = String(draft.key ?? '').trim()
  if (key === '') return undefined
  const label = String(draft.label ?? '').trim() === '' ? key : String(draft.label).trim()
  const type = PARAM_TYPES.includes(draft.type) ? draft.type : 'text'
  const base = { key, label, type }
  if (type === 'text') return { ...base, value: String(draft.value ?? '') }
  if (type === 'boolean') return { ...base, value: draft.value === true }
  if (type === 'select') {
    const options = String(draft.optionsText ?? '').split(',').map(entry => entry.trim()).filter(entry => entry !== '')
    const value = String(draft.value ?? '')
    return { ...base, options, ...(value === '' || !options.includes(value) ? {} : { value }) }
  }
  if (type === 'secret') {
    return { ...base, ref: validSecretRef(draft.ref) ? draft.ref : secretRefForParam(platformId, key) }
  }
  if (type === 'env') return { ...base, env: String(draft.env ?? '').trim() }
  return { ...base, script: String(draft.script ?? '').trim() }
}

/** @param {Record<string, any>} draft */
export function buildPlatform(draft) {
  return {
    id: String(draft.id ?? '').trim(),
    label: String(draft.label ?? '').trim(),
    params: (draft.params ?? [])
      .map(param => paramPayloadOf(param, String(draft.id ?? '').trim()))
      .filter(param => param !== undefined),
  }
}

/** The host request and reload policy for a platform save. */
export function platformSaveRequest(platform, payload, template, active) {
  if (platform !== null && platform !== undefined) {
    return {
      endpoint: 'platform/update',
      payload: { id: platform.id, platform: payload },
      reloadSnapshot: false,
    }
  }
  if (template !== null && template !== undefined) {
    return {
      endpoint: 'platform/define',
      payload: { platform: payload, templateId: template.id, locale: active },
      reloadSnapshot: true,
    }
  }
  return {
    endpoint: 'platform/define',
    payload: { platform: payload },
    reloadSnapshot: false,
  }
}
