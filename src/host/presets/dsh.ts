/** DSH adapter: process-level facts plus the signed-in account balance. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { finalizeMetric } from '../core/extract.ts'
import { formatCurrency } from '../core/format.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

/** Shown when a fact is unavailable: a placeholder, never a fabricated value. */
const MISSING = '—'
const DEEPSEEK_USAGE = 'https://platform.deepseek.com/usage'

type RuntimeSource = { env?: Record<string, string | undefined>, argv?: string[], resourcesPath?: string }

/** @param {string|undefined} installDir @returns {string|undefined} */
function versionOf(installDir) {
  if (typeof installDir !== 'string' || installDir === '') return undefined
  try {
    const manifest = JSON.parse(readFileSync(join(installDir, 'package.json'), 'utf8'))
    return typeof manifest?.version === 'string' ? manifest.version : undefined
  } catch {
    return undefined
  }
}

/** @param {string|number|undefined} value @returns {string} */
function textOf(value) {
  if (value === undefined || value === null || value === '') return MISSING
  return String(value)
}

/** @param {number} seconds @returns {string} e.g. `3d 4h`, `2h 5m`, `42m`. */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds))
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m`
  return `${total}s`
}

/** @param {number} bytes @returns {string} */
export function formatMegabytes(bytes) {
  return `${Math.round(bytes / 1_048_576)} MB`
}

/**
 * Directories worth checking for the running CLI manifest. The Host process
 * does not necessarily receive DSH_INSTALL_DIR (it is set for tool
 * subprocesses), so the packaged Desktop app is also located from the argv
 * the host was launched with and from Electron's resources path.
 */
function installCandidates(override, scope) {
  const dirs = []
  const seen = new Set()
  const add = dir => {
    if (typeof dir !== 'string' || dir === '' || seen.has(dir)) return
    seen.add(dir)
    dirs.push(dir)
  }
  add(override.installDir)
  add(scope.env.DSH_INSTALL_DIR)
  for (const arg of scope.argv) {
    if (typeof arg !== 'string' || !arg.includes('app.asar')) continue
    add(join(arg, 'node_modules', '@deepseek-ai', 'dsh'))
    add(arg)
  }
  if (typeof scope.resourcesPath === 'string' && scope.resourcesPath !== '') {
    add(join(scope.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
    add(join(scope.resourcesPath, 'app.asar', 'dsh'))
    add(join(scope.resourcesPath, 'app.asar'))
  }
  return dirs
}

/**
 * The runtime facts, with an injection point for tests.
 * @param {Record<string, any>} env
 * @param {{env?: Record<string, string|undefined>, argv?: string[], resourcesPath?: string}} [source]
 */
export function dshRuntime(env, source: RuntimeSource = {}) {
  const override = env?.dsh ?? {}
  const scope = {
    env: source.env ?? process.env,
    argv: source.argv ?? process.argv,
    resourcesPath: source.resourcesPath ?? (process as any).resourcesPath,
  }
  const candidates = installCandidates(override, scope)
  let resolvedDir
  let resolvedVersion
  for (const dir of candidates) {
    const found = versionOf(dir)
    if (found === undefined) continue
    resolvedDir = dir
    resolvedVersion = found
    break
  }
  return {
    version: override.version ?? resolvedVersion,
    profile: override.profile ?? scope.env.DSH_PROFILE,
    home: override.home ?? (resolvedDir ?? candidates[0]),
    node: override.node ?? process.versions.node,
    electron: override.electron ?? process.versions.electron,
    uptime: override.uptime ?? process.uptime(),
    memory: override.memory ?? process.memoryUsage().rss,
  }
}

/**
 * Copy a definition-result map into the shared result map.
 * @param {Map<string, any> | undefined} source
 * @param {Map<string, any>} target
 */
function absorb(source, target) {
  for (const [id, metric] of source ?? []) target.set(id, metric)
}

/**
 * Wallet balance from the host account session.
 * @param {Array<Record<string, any>>} defs
 * @param {Record<string, any>} env
 * @param {Map<string, any>} map
 */
async function readBalance(defs, env, map) {
  const at = Date.now()
  const account = env.getAccount?.()
  if (account === undefined) {
    absorb(unconfigured(defs, 'account-service-missing', at), map)
    return
  }
  let state
  try {
    state = await account.getState()
  } catch {
    absorb(failed(defs, { code: 'account-state-failed', message: 'account state failed' }, at), map)
    return
  }
  const link = state?.links?.usageUrl ?? DEEPSEEK_USAGE
  if (state === undefined || state === null || state.status !== 'credential-stored') {
    absorb(unconfigured(defs, 'signed-out', at, link), map)
    return
  }
  let balance
  try {
    balance = await account.getBalance(env.accountMetadata())
  } catch {
    absorb(failed(defs, { code: 'account-read-failed', message: 'account balance failed' }, at), map)
    return
  }
  if (balance === null || balance === undefined) {
    absorb(unconfigured(defs, 'signed-out', at, link), map)
    return
  }
  if (balance.status === 'failed') {
    absorb(failed(defs, { code: 'balance-failed', message: 'platform balance query failed' }, at), map)
    return
  }
  const wallets = Array.isArray(balance.value) ? balance.value : []
  const bonus = Array.isArray(balance.bonusWallets) ? balance.bonusWallets : []
  const wallet = wallets.find(entry => entry.currency === 'CNY') ?? wallets[0]
  if (wallet === undefined) {
    absorb(failed(defs, { code: 'no-wallet', message: 'no wallet in the response' }, at), map)
    return
  }
  const positiveBonus = bonus.filter(entry => Number(entry.balance) > 0)
  const note = positiveBonus.length === 0
    ? undefined
    : `赠 ${positiveBonus.map(entry => formatCurrency(entry.balance, entry.currency === 'USD' ? '$' : '¥')).join(' · ')}`
  for (const def of defs) {
    try {
      const metric = finalizeMetric(def, { value: wallet.balance, currency: wallet.currency, link }, at)
      if (def.fields?.includeBonus !== false && note !== undefined) (metric as any).note = note
      map.set(def.id, metric)
    } catch (error) {
      map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'invalid-value', message: error.message } }))
    }
  }
}

/**
 * Process-level runtime facts.
 * @param {Array<Record<string, any>>} defs
 * @param {Record<string, any>} env
 * @param {Map<string, any>} map
 */
function readRuntime(defs, env, map) {
  const at = Date.now()
  const runtime = dshRuntime(env)
  for (const def of defs) {
    const field = def.fields?.field ?? 'version'
    let value
    if (field === 'uptime') value = formatDuration(Number(runtime.uptime) || 0)
    else if (field === 'memory') value = formatMegabytes(Number(runtime.memory) || 0)
    else value = textOf(runtime[field])
    map.set(def.id, finalizeMetric({ ...def, format: { kind: 'text' } }, { value }, at))
  }
}

/** @type {import('./types.ts').Preset} */
export const dsh = {
  id: 'dsh',
  label: { en: 'DeepSeek Harness', zh: 'DeepSeek Harness' },
  status: 'ready',
  builtin: true,
  async statusHook(env) {
    try {
      const account = env.getAccount?.()
      const state = await account?.getState?.()
      return state?.status === 'credential-stored' ? 'signed-in' : 'signed-out'
    } catch {
      return 'unknown'
    }
  },
  interfaces: [
    {
      id: 'balance',
      label: { en: 'Account balance', zh: '账户余额' },
      capability: 'balance',
      status: 'ready',
      shaped: true,
      fields: [{ id: 'includeBonus', label: { en: 'Include bonus credit', zh: '显示赠送余额' }, type: 'boolean' }],
    },
    {
      id: 'info',
      label: { en: 'Runtime', zh: '运行时' },
      capability: 'local',
      status: 'ready',
      shaped: true,
      fields: [{
        id: 'field',
        label: { en: 'Field', zh: '字段' },
        type: 'select',
        options: ['version', 'profile', 'home', 'node', 'electron', 'uptime', 'memory'],
        optionLabels: {
          version: { en: 'Version', zh: '版本' },
          profile: { en: 'Runtime profile', zh: '运行 profile' },
          home: { en: 'Install directory', zh: '安装目录' },
          node: { en: 'Node version', zh: 'Node 版本' },
          electron: { en: 'Electron version', zh: 'Electron 版本' },
          uptime: { en: 'Uptime', zh: '运行时长' },
          memory: { en: 'Memory', zh: '内存占用' },
        },
      }],
    },
  ],
  sourceKey(def) {
    return def.interface === 'balance' ? 'dsh:balance' : `dsh:${def.fields?.field ?? 'version'}`
  },
  async read(defs, env) {
    const map = new Map()
    const balanceDefs = defs.filter(def => def.interface === 'balance')
    const runtimeDefs = defs.filter(def => def.interface !== 'balance')
    if (balanceDefs.length > 0) await readBalance(balanceDefs, env, map)
    if (runtimeDefs.length > 0) readRuntime(runtimeDefs, env, map)
    return map
  },
}
