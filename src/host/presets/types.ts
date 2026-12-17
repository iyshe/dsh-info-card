/**
 * Model contracts for the platform/parameter/function-expression architecture.
 * JSDoc-only types; importing this module has no runtime effect.
 *
 * A platform is a namespace: it declares parameters and hosts metadata items.
 * It owns no address, authentication, headers, interfaces or adapter identity.
 *
 * @typedef {'text'|'boolean'|'select'|'secret'|'env'|'expression'} ParamType
 *
 * @typedef {Object} PlatformParam
 * @property {string} key - reference name, `{A-Za-z_}{0,63}`
 * @property {string | {en: string, zh: string}} label
 * @property {ParamType} type
 * @property {any} [value] - literal value for text/boolean/select
 * @property {string[]} [options] - select options
 * @property {string} [ref] - credential reference for `secret`
 * @property {string} [env] - environment variable name for `env`
 * @property {string} [expression] - expression for `expression` parameters
 * @property {string} [help]
 * @property {boolean} [editable] - built-in platforms only: the value may be edited
 *
 * @typedef {Object} Platform
 * @property {string} id
 * @property {string | { en: string, zh: string }} label
 * @property {boolean} [builtin]
 * @property {string} [preset] - stable preset id: the platform was installed by the preset installer
 * @property {PlatformParam[]} params
 *
 * @typedef {{ kind: 'expression', expression: string }
 *   | { kind: 'request', method: 'GET'|'POST', url: string, headers?: Record<string, string>, query?: Record<string, string>, body?: any }} MetadataValue
 *
 * @typedef {Object} SignSpec
 * @property {string} scheme - `volc-v4`, `aws-v4`, `hmac-auth` or `basic`
 * @property {Record<string, string>} [credentials] - role -> platform parameter key
 * @property {Record<string, any>} [options]
 *
 * @typedef {Object} MetadataDef
 * @property {string} id
 * @property {string} label
 * @property {string} platform
 * @property {MetadataValue} [value]
 * @property {SignSpec} [sign]
 * @property {Record<string, any>} [extract] - request extraction paths
 * @property {Record<string, any>} format
 * @property {Record<string, any>} display
 * @property {{ intervalSec: number }} [refresh]
 * @property {{ url: string }} [link]
 * @property {boolean} [locked] - built-in catalog entry
 *
 * @typedef {Object} FunctionInput
 * @property {string} name
 * @property {{ en: string, zh: string }} label
 * @property {'text'|'number'|'boolean'|'any'} type
 * @property {string[]} [options]
 * @property {boolean} [required]
 * @property {any} [default]
 * @property {boolean} [rest] - collects the remaining positional arguments
 * @property {{ en: string, zh: string }} [help]
 *
 * @typedef {'text'|'number'|'boolean'|'time'|'any'
 *   | { type: 'record', fields: Array<{ name: string, type: any, optional?: boolean }> }} FunctionOutput
 *
 * @typedef {Object} FunctionSpec
 * @property {string} id
 * @property {'pure'|'host'|'signer'} kind
 * @property {{ en: string, zh: string }} label
 * @property {FunctionInput[]} inputs
 * @property {FunctionOutput} output
 * @property {boolean} [volatile] - non-deterministic: results are not cached
 * @property {boolean} [deprecated] - kept for stored expressions but hidden from the editor catalog
 * @property {boolean} [platformScoped] - the call depends on the host platform (cache key includes it)
 * @property {string[]} [needsParams] - host platform parameters the implementation reads
 * @property {(args: Record<string, any>, ctx: Record<string, any>) => any} run
 * @property {(args: Record<string, any>) => string} [cacheKey]
 *
 * @typedef {Object} PlatformRuntime
 * @property {string} id
 * @property {string | { en: string, zh: string }} label
 * @property {boolean} builtin
 * @property {string} [preset] - stable preset id preserved from the stored platform record
 * @property {PlatformParam[]} params
 * @property {(def: MetadataDef) => string} sourceKey
 * @property {(defs: MetadataDef[], env: Record<string, any>, signal?: AbortSignal) => Promise<Map<string, any>>} read
 * @property {(def: MetadataDef, env: Record<string, any>, signal?: AbortSignal) => Promise<{ status: string, metric?: any, error?: any }>} [probe]
 * @property {(env: Record<string, any>) => Promise<string>} [statusHook]
 */

export {}
