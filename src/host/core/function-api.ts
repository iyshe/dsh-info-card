/**
 * Public ctx paths for whitelisted host functions. Paths are relative to
 * `ctx`; util tools include formatting under `util.format`, while external
 * platform integrations live under `integration.<provider>`.
 */
export const FUNCTION_API_PATHS = {
  formatTime: 'util.formatTime',
  now: 'util.now',
  md5: 'util.md5',
  sha256: 'util.sha256',
  hmac: 'util.hmac',
  base64: 'util.base64',
  urlencode: 'util.urlencode',
  sort: 'util.sort',
  join: 'util.join',
  sum: 'util.sum',
  randomInt: 'util.randomInt',
  number: 'util.number',
  text: 'util.text',
  boolean: 'util.boolean',
  getIp: 'util.getIp',
  ipToLocation: 'util.ipToLocation',
  hostInfo: 'util.hostInfo',
  dshBalance: 'integration.dsh.balance',
  dshUsage: 'integration.dsh.usage',
  arkUsage: 'integration.ark.codingPlanUsage',
  githubStars: 'integration.github.stars',
  githubWatchers: 'integration.github.watchers',
  githubForks: 'integration.github.forks',
}

export const UTIL_HELPER_PATHS = {
  error: 'util.error',
  maybeNumber: 'util.maybeNumber',
  extract: 'util.extract',
  requireParam: 'util.requireParam',
  requireEnv: 'util.requireEnv',
}

/** @param {string} id */
export function functionApiPath(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(FUNCTION_API_PATHS, id)
    ? FUNCTION_API_PATHS[id]
    : undefined
}
