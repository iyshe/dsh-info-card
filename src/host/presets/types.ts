/**
 * Adapter contracts. These are JSDoc-only types; importing this module has no
 * runtime effect.
 *
 * @typedef {{ en: string, zh: string }} LocalizedText
 * @typedef {{ id: string, label: LocalizedText, type?: string, options?: string[] }} PresetField
 * @typedef {{ id: string, label: LocalizedText, capability: string, status: string, fields: PresetField[] }} PresetInterface
 * @typedef {{ status: string, metric?: any, shape?: any, error?: { code?: string, message?: string } }} PresetProbe
 *
 * @typedef {Object} Preset
 * @property {string} id
 * @property {LocalizedText} label
 * @property {string} status - `ready` or `unverified`.
 * @property {PresetInterface[]} interfaces
 * @property {(def: Record<string, any>) => string} sourceKey - Fetch-group key for one definition.
 * @property {(defs: Array<Record<string, any>>, env: Record<string, any>, signal?: AbortSignal) => Promise<Map<string, any>>} read
 * @property {(def: Record<string, any>, env: Record<string, any>, signal?: AbortSignal) => Promise<PresetProbe>} [probe]
 */

export {}