/** Platform parameter helpers that need no evaluation (templates, literal values). */

const TOKEN = /\{(param|env):([A-Za-z_][A-Za-z0-9_]*)\}/g

export function missingError(kind, name, unconfigured = true) {
  const error: any = new Error(kind === 'env' ? `environment variable is not set: ${name}` : `parameter is not configured: ${name}`)
  error.code = kind === 'env' ? 'missing-env' : kind === 'credential' ? 'missing-credential' : 'missing-param'
  error.unconfigured = unconfigured
  error.field = name
  return error
}

function processEnvOf(env) {
  return env?.processEnv ?? process.env
}

/**
 * Synchronous values for characters that need no evaluation: literals,
 * booleans, selects and environment variables. Used for fetch-group keys.
 * Expression parameters are intentionally left unresolved so the key stays
 * stable across waves.
 * @param {Record<string, any>} platform
 * @param {Record<string, any>} env
 */
export function literalValues(platform, env) {
  const values = {}
  for (const param of platform?.params ?? []) {
    if (param?.type === 'text' || param?.type === 'boolean' || param?.type === 'select') values[param.key] = param.value
    if (param?.type === 'env' && typeof param.env === 'string' && param.env !== '') {
      const value = processEnvOf(env)[param.env]
      if (value !== undefined) values[param.key] = value
    }
  }
  return values
}

/**
 * Replace `{param:name}` and `{env:NAME}` placeholders in request templates.
 * In loose mode unknown placeholders survive, so a fetch-group key stays stable.
 * @param {string} template
 * @param {Record<string, any>} values
 * @param {{ loose?: boolean }} [options]
 */
export function renderTemplate(template, values, options: any = {}) {
  if (typeof template !== 'string') return template
  return template.replace(TOKEN, (match, kind, name) => {
    if (Object.prototype.hasOwnProperty.call(values, name)) return String(values[name])
    if (options.loose === true) return match
    throw missingError(kind, name)
  })
}

/** @param {unknown} value @param {Record<string, any>} values @param {{ loose?: boolean }} [options] */
export function renderValue(value, values, options = {}) {
  if (typeof value === 'string') return renderTemplate(value, values, options)
  if (Array.isArray(value)) return value.map(entry => renderValue(entry, values, options))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) out[key] = renderValue(entry, values, options)
    return out
  }
  return value
}
