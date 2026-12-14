/** Registry of built-in platform adapters, user platforms and the editor catalog projection. */
import { system } from './system.ts'
import { dsh } from './dsh.ts'
import { wttr } from './wttr.ts'
import { createHttpPreset } from './http.ts'
import { createVolcengineArkPreset, volcengineArkPlatformType } from './volcengine-ark.ts'
import { failed } from '../metric-result.ts'

/** Platform types a user can pick when creating a platform, keyed by adapter id. */
const ADAPTERS = new Map([
  [volcengineArkPlatformType.adapter, createVolcengineArkPreset],
])

/** Every platform type declared by a code adapter, in selector order. */
export const platformTypes = [volcengineArkPlatformType]

/**
 * An adapter a stored platform names but this version does not register: the
 * platform stays visible and every item reports why it cannot read.
 * @param {Record<string, any>} platform
 */
function createUnknownAdapterPreset(platform) {
  return {
    id: platform.id,
    label: { en: platform.label ?? platform.id, zh: platform.label ?? platform.id },
    builtin: false,
    kind: 'adapter',
    adapter: platform.adapter,
    platform,
    status: 'missing-credentials',
    interfaces: [],
    sourceKey() {
      return `unknown-adapter:${String(platform.adapter)}`
    },
    async read(defs) {
      return failed(defs, { code: 'unknown-adapter', message: `the adapter ${String(platform.adapter)} is not registered` }, Date.now())
    },
  }
}

/**
 * @param {Array<Record<string, any>>} [platforms] user platform descriptors.
 * @returns {import('./types.ts').Preset[]}
 */
export function createPresets(platforms: Array<Record<string, any>> = []) {
  const user = (platforms ?? []).map(platform => {
    if (platform?.kind !== 'adapter') return createHttpPreset(platform)
    const create = ADAPTERS.get(platform.adapter)
    return create === undefined ? createUnknownAdapterPreset(platform) : create(platform)
  })
  return [system, dsh, wttr, ...user]
}

/**
 * Project the preset list for the editor: text and static metadata only, never secrets.
 * @param {ReturnType<typeof createPresets>} presets
 */
export function presetCatalog(presets) {
  return presets.map(preset => ({
    id: preset.id,
    label: preset.label,
    status: preset.status,
    builtin: preset.builtin === true,
    kind: preset.kind,
    adapter: preset.adapter,
    baseUrl: preset.platform?.baseUrl,
    auth: preset.platform?.auth,
    params: preset.platform?.params,
    interfaces: (preset.interfaces ?? []).map(entry => ({
      id: entry.id,
      label: entry.label,
      capability: entry.capability,
      status: entry.status,
      shaped: entry.shaped === true,
      defaults: entry.defaults,
      method: entry.method,
      path: entry.path,
      query: entry.query,
      body: entry.body,
      fields: entry.fields,
    })),
  }))
}

/**
 * The platform types the New Platform dialog offers. A projection of the
 * adapter contracts, with no stored platform and no secret.
 */
export function platformTypeCatalog() {
  return platformTypes.map(type => ({
    id: type.id,
    adapter: type.adapter,
    label: type.label,
    docs: type.docs,
    connection: type.connection,
    interfaces: type.interfaces,
  }))
}
