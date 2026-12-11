/** Registry of built-in platform adapters and the editor catalog projection. */
import { deepseek } from './deepseek.ts'
import { volcengine } from './volcengine.ts'
import { qianfan } from './qianfan.ts'
import { system } from './system.ts'
import { custom } from './custom.ts'

/** @returns {import('./types.ts').Preset[]} */
export function createPresets() {
  return [deepseek, volcengine, qianfan, system, custom]
}

/**
 * Project the preset list for the editor: text and static metadata only.
 * @param {ReturnType<typeof createPresets>} presets
 */
export function presetCatalog(presets) {
  return presets.map(preset => ({
    id: preset.id,
    label: preset.label,
    status: preset.status,
    interfaces: preset.interfaces.map(entry => ({
      id: entry.id,
      label: entry.label,
      capability: entry.capability,
      status: entry.status,
      fields: entry.fields,
    })),
  }))
}