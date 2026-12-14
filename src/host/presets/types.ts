/**
 * Adapter contracts. These are JSDoc-only types; importing this module has no
 * runtime effect.
 *
 * @typedef {{ en: string, zh: string }} LocalizedText
 * @typedef {{ id: string, label: LocalizedText, type?: string, options?: string[], optionLabels?: Record<string, LocalizedText>, required?: boolean, default?: string, help?: LocalizedText }} PresetField
 * @typedef {{ id: string, label: LocalizedText, capability: string, status: string, fields: PresetField[], shaped?: boolean, defaults?: { format?: Record<string, any>, display?: Record<string, any>, formatByField?: Record<string, Record<string, Record<string, any>>> } }} PresetInterface
 * @typedef {{ status: string, metric?: any, shape?: any, error?: { code?: string, message?: string } }} PresetProbe
 *
 * @typedef {Object} Preset
 * @property {string} id
 * @property {LocalizedText} label
 * @property {string} status - `ready`, `missing-credentials`, `signed-in`, `signed-out` or `unverified`, or a hook resolved by the Host.
 * @property {boolean} [builtin] - true for code adapters, false/undefined for HTTP or adapter user platforms.
 * @property {'http'|'adapter'} [kind] - user platform kind; built-in adapters leave it undefined.
 * @property {string} [adapter] - adapter id for a user platform of `kind: 'adapter'`.
 * @property {Record<string, any>} [platform] - the user descriptor an HTTP or adapter preset was built from.
 * @property {PresetInterface[]} interfaces
 * @property {(def: Record<string, any>) => string} sourceKey - Fetch-group key for one definition.
 * @property {(defs: Array<Record<string, any>>, env: Record<string, any>, signal?: AbortSignal) => Promise<Map<string, any>>} read
 * @property {(def: Record<string, any>, env: Record<string, any>, signal?: AbortSignal) => Promise<PresetProbe>} [probe]
 * @property {(env: Record<string, any>) => string | Promise<string>} [statusHook]
 *
 * @typedef {'text'|'secret'|'select'} ConnectionFieldType
 * @typedef {Object} ConnectionField
 * @property {string} id - parameter (or secret) name handed to the adapter.
 * @property {LocalizedText} label
 * @property {ConnectionFieldType} type
 * @property {'param'|'secret'} [target] - `param` is a non-secret stored parameter; `secret` is written to the credential service.
 * @property {boolean} [required]
 * @property {string[]} [options]
 * @property {string} [default]
 * @property {LocalizedText} [help]
 *
 * @typedef {Object} ConnectionContract
 * @property {string} baseUrl - fixed base URL; the user cannot override it.
 * @property {{ type: 'secret', secretRefPattern: string }} auth - credential reference pattern, `{id}` replaced by the platform id.
 * @property {ConnectionField[]} fields - the only fields the platform may carry.
 * @property {Array<{ label: LocalizedText, value: string }>} fixed - read-only values shown in the editor.
 *
 * @typedef {Object} PlatformType
 * @property {string} id - platform-type id selected in the New Platform dialog.
 * @property {string} adapter - registered adapter id stored on the platform.
 * @property {LocalizedText} label
 * @property {ConnectionContract} connection
 * @property {PresetInterface[]} interfaces
 * @property {LocalizedText} [docs]
 */

export {}
