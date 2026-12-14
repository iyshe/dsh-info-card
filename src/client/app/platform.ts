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
  const cleaned = String(id ?? '').replace(/[^A-Za-z0-9_]/g, '_')
  return `IC_${cleaned}`.slice(0, 64)
}

const REFERENCE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function validSecretRef(ref) {
  return typeof ref === 'string' && REFERENCE.test(ref)
}

export function newPlatformDraft() {
  return {
    id: `p${Date.now().toString(36).slice(-6)}`,
    label: '',
    baseUrl: '',
    auth: {
      type: 'none'
    },
    params: []
  }
}

export function platformDraftOf(platform, active) {
  if (platform === null || platform === undefined) return newPlatformDraft()
  return {
    id: platform.id,
    label: localized(platform.label, active),
    baseUrl: platform.baseUrl ?? '',
    auth: {
      type: platform.auth?.type ?? 'none',
      secretRef: validSecretRef(platform.auth?.secretRef) ? platform.auth.secretRef : secretRefFor(platform.id),
      name: platform.auth?.name
    },
    params: (platform.params ?? []).map(param => ({
      key: param.key,
      label: localized(param.label, active),
      type: param.type ?? 'text',
      value: typeof param.value === 'string' ? param.value : ''
    }))
  }
}

export function buildPlatform(draft) {
  const auth = draft.auth.type === 'none' ? {
    type: 'none'
  } : {
    type: draft.auth.type,
    secretRef: draft.auth.secretRef ?? secretRefFor(draft.id),
    ...(draft.auth.name ? {
      name: draft.auth.name
    } : {})
  }
  return {
    id: draft.id.trim(),
    label: draft.label.trim(),
    baseUrl: draft.baseUrl.trim(),
    auth,
    params: draft.params.filter(param => param.key.trim() !== '').map(param => ({
      key: param.key.trim(),
      label: param.label.trim() === '' ? param.key.trim() : param.label.trim(),
      type: 'text',
      value: param.value ?? ''
    }))
  }
}

/** Rebuild a platform connection descriptor; interfaces no longer live on the platform. */
export function buildDescriptor(platform, active) {
  return {
    id: platform.id,
    label: localized(platform.label, active) || platform.id,
    baseUrl: platform.baseUrl,
    auth: platform.auth ?? {
      type: 'none'
    },
    params: platform.params ?? []
  }
}
