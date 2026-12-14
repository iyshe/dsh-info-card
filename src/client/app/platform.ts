/** Pure platform/interface draft helpers shared by the platform and interface dialogs. */

export function localized(value, active) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return value[active.startsWith('zh') ? 'zh' : 'en'] ?? value.en ?? ''
  return String(value)
}

/** Localized "platform · readout" source label for one metadata definition. */
export function metadataSourceOf(def, platforms, active) {
  const platform = (platforms ?? []).find(entry => entry.id === def.preset)
  const platformLabel = localized(platform?.label, active) || def.preset
  if (def.interface === undefined || def.interface === null) return platformLabel
  const readout = (platform?.interfaces ?? []).find(entry => entry.id === def.interface)
  return `${platformLabel} · ${localized(readout?.label, active) || def.interface}`
}

/** DSH credential refs allow letters, digits and underscores; platform ids may carry hyphens. */
export function secretRefFor(id) {
  return secretRefForPattern('IC_{id}', id)
}

/**
 * The credential reference a platform type declares, with `{id}` replaced by
 * the sanitized platform id.
 * @param {string|undefined} pattern
 * @param {string} id
 */
export function secretRefForPattern(pattern, id) {
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  const template = typeof pattern === 'string' && pattern !== '' ? pattern : 'IC_{id}'
  return template.replace('{id}', cleaned).slice(0, 64)
}

const REFERENCE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function validSecretRef(ref) {
  return typeof ref === 'string' && REFERENCE.test(ref)
}

/** One draft param per non-secret connection field of a platform type. */
function draftParamsOf(type) {
  const fields = type?.connection?.fields ?? []
  return fields
    .filter(field => field.target !== 'secret')
    .map(field => ({
      key: field.id,
      label: localized(field.label, 'en') || field.id,
      type: field.type === 'select' ? 'select' : 'text',
      value: typeof field.default === 'string'
        ? field.default
        : field.type === 'select' ? (field.options?.[0] ?? '') : '',
      ...(Array.isArray(field.options) ? { options: [...field.options] } : {}),
    }))
}

/**
 * A new draft: a plain HTTP platform without a type, or an adapter platform
 * initialized from the type's connection contract.
 * @param {Record<string, any>} [platformType]
 * @param {string} [id]
 */
export function newPlatformDraft(platformType = undefined, id = undefined) {
  const platformId = typeof id === 'string' && id !== '' ? id : `p${Date.now().toString(36).slice(-6)}`
  if (platformType === null || platformType === undefined) {
    return {
      id: platformId,
      label: '',
      kind: 'http',
      baseUrl: '',
      auth: { type: 'none' },
      params: [],
    }
  }
  const connection = platformType.connection ?? {}
  return {
    id: platformId,
    label: '',
    kind: 'adapter',
    adapter: platformType.adapter ?? platformType.id,
    baseUrl: connection.baseUrl ?? '',
    auth: {
      type: 'secret',
      secretRef: secretRefForPattern(connection.auth?.secretRefPattern, platformId),
    },
    params: draftParamsOf(platformType),
  }
}

export function platformDraftOf(platform, active) {
  if (platform === null || platform === undefined) return newPlatformDraft()
  const kind = platform.kind === 'adapter' ? 'adapter' : 'http'
  return {
    id: platform.id,
    label: localized(platform.label, active),
    kind,
    ...(kind === 'adapter' ? { adapter: platform.adapter } : {}),
    baseUrl: platform.baseUrl ?? '',
    auth: {
      type: platform.auth?.type ?? 'none',
      secretRef: validSecretRef(platform.auth?.secretRef) ? platform.auth.secretRef : secretRefFor(platform.id),
      name: platform.auth?.name,
    },
    params: (platform.params ?? []).map(param => ({
      key: param.key,
      label: localized(param.label, active),
      type: param.type ?? 'text',
      value: typeof param.value === 'boolean' ? param.value : typeof param.value === 'string' ? param.value : '',
      ...(Array.isArray(param.options) ? { options: [...param.options] } : {}),
    })),
  }
}

export function buildPlatform(draft) {
  const kind = draft.kind === 'adapter' ? 'adapter' : 'http'
  const auth = kind === 'adapter'
    ? { type: 'secret', secretRef: draft.auth?.secretRef ?? secretRefFor(draft.id) }
    : draft.auth.type === 'none'
      ? { type: 'none' }
      : {
          type: draft.auth.type,
          secretRef: draft.auth.secretRef ?? secretRefFor(draft.id),
          ...(draft.auth.name ? { name: draft.auth.name } : {}),
        }
  return {
    id: draft.id.trim(),
    label: draft.label.trim(),
    ...(kind === 'adapter' ? { kind: 'adapter', adapter: draft.adapter } : {}),
    baseUrl: draft.baseUrl.trim(),
    auth,
    params: draft.params.filter(param => param.key.trim() !== '').map(param => ({
      key: param.key.trim(),
      label: param.label.trim() === '' ? param.key.trim() : param.label.trim(),
      type: param.type === 'select' ? 'select' : 'text',
      value: param.value ?? '',
      ...(param.type === 'select' && Array.isArray(param.options) ? { options: [...param.options] } : {}),
    })),
  }
}

/** Rebuild a platform connection descriptor; interfaces no longer live on the platform. */
export function buildDescriptor(platform, active) {
  return {
    id: platform.id,
    label: localized(platform.label, active) || platform.id,
    ...(platform.kind === 'adapter' ? { kind: 'adapter', adapter: platform.adapter } : {}),
    baseUrl: platform.baseUrl,
    auth: platform.auth ?? {
      type: 'none'
    },
    params: platform.params ?? []
  }
}

/**
 * The adapter platform types offered by the New Platform dialog.
 * @param {Array<Record<string, any>>|undefined} platformTypes
 * @param {string} active
 */
export function platformTypeOptions(platformTypes, active) {
  return (platformTypes ?? []).map(type => ({
    value: type.adapter ?? type.id,
    label: localized(type.label, active) || type.id,
  }))
}
