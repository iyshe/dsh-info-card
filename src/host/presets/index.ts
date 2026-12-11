/** Registry of built-in platform adapters, user HTTP platforms and the editor catalog projection. */
import { system } from './system.ts'
import { dsh } from './dsh.ts'
import { wttr } from './wttr.ts'
import { createHttpPreset } from './http.ts'

/**
 * @param {Array<Record<string, any>>} [platforms] user HTTP platform descriptors.
 * @returns {import('./types.ts').Preset[]}
 */
export function createPresets(platforms: Array<Record<string, any>> = []) {
  return [system, dsh, wttr, ...(platforms ?? []).map(createHttpPreset)]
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
    baseUrl: preset.platform?.baseUrl,
    auth: preset.platform?.auth,
    params: preset.platform?.params,
    interfaces: (preset.interfaces ?? []).map(entry => ({
      id: entry.id,
      label: entry.label,
      capability: entry.capability,
      status: entry.status,
      shaped: entry.shaped === true,
      method: entry.method,
      path: entry.path,
      query: entry.query,
      body: entry.body,
      fields: entry.fields,
    })),
  }))
}