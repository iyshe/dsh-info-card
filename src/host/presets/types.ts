/**
 * Adapter contracts. These are JSDoc-only types; importing this module has no
 * runtime effect.
 *
 * @typedef {{ en: string, zh: string }} LocalizedText
 * @typedef {{ id: string, label: LocalizedText, type?: string, options?: string[], optionLabels?: Record<string, LocalizedText> }} PresetField
 * @typedef {{ id: string, label: LocalizedText, capability: string, status: string, fields: PresetField[], shaped?: boolean }} PresetInterface
 * @typedef {{ status: string, metric?: any, shape?: any, error?: { code?: string, message?: string } }} PresetProbe
 *
 * @typedef {Object} Preset
 * @property {string} id
 * @property {LocalizedText} label
 * @property {string} status - `ready` or `unverified`, or a hook resolved by the Host.
 * @property {boolean} [builtin] - true for code adapters, false/undefined for HTTP platforms.
 * @property {Record<string, any>} [platform] - the user descriptor an HTTP preset was built from.
 * @property {PresetInterface[]} interfaces
 * @property {(def: Record<string, any>) => string} sourceKey - Fetch-group key for one definition.
 * @property {(defs: Array<Record<string, any>>, env: Record<string, any>, signal?: AbortSignal) => Promise<Map<string, any>>} read
 * @property {(def: Record<string, any>, env: Record<string, any>, signal?: AbortSignal) => Promise<PresetProbe>} [probe]
 * @property {(env: Record<string, any>) => string | Promise<string>} [statusHook]
 */

export {}