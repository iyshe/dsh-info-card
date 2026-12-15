/** Pure platform/parameter draft helpers shared by the platform and metadata dialogs. */

export function localized(value, active) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return value[active.startsWith('zh') ? 'zh' : 'en'] ?? value.en ?? ''
  return String(value)
}

const SOURCE_LABELS = {
  expression: { zh: '表达式', en: 'Expression' },
  request: { zh: '请求', en: 'Request' },
  link: { zh: '链接', en: 'Link' },
}

/** Localized "platform · value kind" source label for one metadata definition. */
export function metadataSourceOf(def, platforms, active) {
  const platform = (platforms ?? []).find(entry => entry.id === def.platform)
  const platformLabel = localized(platform?.label, active) || def.platform
  const kind = def.format?.kind === 'link' ? 'link' : def.value?.kind
  if (kind === undefined) return platformLabel
  return `${platformLabel} · ${localized(SOURCE_LABELS[kind] ?? kind, active)}`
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

export const PARAM_TYPES = ['text', 'boolean', 'select', 'secret', 'env', 'expression']

export function defaultParam(type = 'text') {
  return {
    key: '',
    label: '',
    type,
    value: type === 'boolean' ? false : '',
    optionsText: '',
    ref: '',
    env: '',
    expression: '',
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
    expression: typeof param?.expression === 'string' ? param.expression : '',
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

export function platformDraftOf(platform, active) {
  if (platform === null || platform === undefined) return newPlatformDraft()
  return {
    id: platform.id,
    label: localized(platform.label, active),
    params: (platform.params ?? []).map(paramDraftOf),
  }
}

/** Build an editable platform draft from a built-in template catalog entry. */
export function templateDraftOf(template) {
  const platform = template?.platform ?? {}
  const id = typeof platform.id === 'string' && platform.id !== '' ? platform.id : String(template?.id ?? '')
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
  return { ...base, expression: String(draft.expression ?? '').trim() }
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
