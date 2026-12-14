/** DSH adapter: process-level facts plus the signed-in account balance. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aggregateCost, aggregateTokens, parseUsageEnvelope, usageWindow } from '../core/deepseek-usage.ts'
import { finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { formatCurrency } from '../core/format.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

/** Shown when a fact is unavailable: a placeholder, never a fabricated value. */
const MISSING = '—'
const DEEPSEEK_USAGE = 'https://platform.deepseek.com/usage'
const DEFAULT_ORIGIN = 'https://platform.deepseek.com'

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
 * The account-level usage groups of one read: the scheduler already groups by
 * source key, but the fields are re-grouped here so a mixed set still makes at
 * most one request per distinct endpoint, window and key.
 * @param {Array<Record<string, any>>} defs
 */
function usageGroups(defs) {
  const groups = new Map()
  for (const def of defs) {
    const scope = def.fields?.scope === 'dsh' || def.fields?.scope === 'key' ? def.fields.scope : 'account'
    const window = def.fields?.window === 'month' ? 'month' : 'today'
    const metric = def.fields?.metric === 'tokens' ? 'tokens' : 'cost'
    const keyId = typeof def.fields?.keyId === 'string' ? def.fields.keyId.trim() : ''
    const key = `${scope}|${window}|${metric}|${keyId}`
    if (!groups.has(key)) groups.set(key, { defs: [], scope, window, metric, keyId })
    groups.get(key).defs.push(def)
  }
  return groups
}

/**
 * One usage request for one group and one shaped metric per item.
 * @param {{defs: Array<Record<string, any>>, scope: string, window: string, metric: string, keyId: string}} group
 * @param {{origin?: string, token: string, requestHeaders?: Record<string, string>}} session
 * @param {Record<string, any>} env
 * @param {number} at
 * @param {Map<string, any>} map
 * @param {AbortSignal} [signal]
 */
async function readUsageGroup(group, session, env, at, map, signal) {
  if (group.scope === 'key' && group.keyId === '') {
    absorb(unconfigured(group.defs, 'missing-key', at, DEEPSEEK_USAGE), map)
    return
  }
  const offset = env.accountMetadata?.().timezoneOffsetSeconds ?? -new Date().getTimezoneOffset() * 60
  const range = usageWindow(at, offset, group.window)
  const origin = typeof session.origin === 'string' && session.origin !== '' ? session.origin : DEFAULT_ORIGIN
  const target = new URL(`/api/v0/usage/by_api_key/${group.metric === 'tokens' ? 'amount' : 'cost'}`, origin)
  target.searchParams.set('start', String(range.start))
  target.searchParams.set('end', String(range.end))
  target.searchParams.set('tz', String(range.tz))

  let payload
  try {
    payload = await safeFetchJson({
      url: target.href,
      method: 'GET',
      headers: { ...(session.requestHeaders ?? {}), 'x-dsh-auth-token': session.token },
      timeoutMs: env.fetchPolicy?.timeoutMs,
      maxBytes: env.fetchPolicy?.maxResponseBytes,
      allowHttp: env.fetchPolicy?.allowHttp,
      signal,
      fetchImpl: env.fetchImpl,
      lookupImpl: env.lookupImpl,
    })
  } catch (error) {
    absorb(failed(group.defs, { code: error.code ?? 'usage-request-failed', message: error.message ?? 'usage request failed' }, at), map)
    return
  }

  const parsed = parseUsageEnvelope(payload)
  if (parsed.error !== undefined) {
    if (parsed.error.code === 'not-signed-in' || parsed.error.code === 'token-invalid') {
      absorb(unconfigured(group.defs, 'signed-out', at, DEEPSEEK_USAGE), map)
    } else {
      absorb(failed(group.defs, parsed.error, at), map)
    }
    return
  }

  const aggregate: any = group.metric === 'tokens'
    ? aggregateTokens(parsed.data, group.scope, group.keyId)
    : aggregateCost(parsed.data, group.scope, group.keyId)
  const fields = group.metric === 'tokens'
    ? { value: aggregate.value }
    : { value: aggregate.value, currency: aggregate.currency }
  for (const def of group.defs) {
    try {
      map.set(def.id, finalizeMetric(def, fields, at))
    } catch (error) {
      map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'invalid-value', message: error.message ?? 'value is not numeric' } }))
    }
  }
}

/**
 * Account-level usage from the signed-in platform session.
 * @param {Array<Record<string, any>>} defs
 * @param {Record<string, any>} env
 * @param {Map<string, any>} map
 * @param {AbortSignal} [signal]
 */
async function readUsage(defs, env, map, signal) {
  const at = Date.now()
  let session
  try {
    session = await env.getPlatformSession?.()
  } catch {
    session = undefined
  }
  if (session === null || session === undefined || typeof session.token !== 'string' || session.token === '') {
    absorb(unconfigured(defs, 'signed-out', at, DEEPSEEK_USAGE), map)
    return
  }
  for (const group of usageGroups(defs).values()) {
    await readUsageGroup(group, session, env, at, map, signal)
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
    {
      id: 'usage',
      label: { en: 'Account usage', zh: '账户用量' },
      capability: 'usage',
      status: 'ready',
      shaped: true,
      defaults: {
        format: { kind: 'currency' },
        display: { type: 'text', options: {} },
        formatByField: {
          metric: { cost: { kind: 'currency' }, tokens: { kind: 'tokens' } },
        },
      },
      fields: [
        {
          id: 'scope',
          label: { en: 'Scope', zh: '范围' },
          type: 'select',
          options: ['account', 'dsh', 'key'],
          optionLabels: {
            account: { en: 'All keys', zh: '全部 Key' },
            dsh: { en: 'Harness key', zh: 'Harness Key' },
            key: { en: 'One key', zh: '指定 Key' },
          },
        },
        {
          id: 'window',
          label: { en: 'Window', zh: '时间范围' },
          type: 'select',
          options: ['today', 'month'],
          optionLabels: {
            today: { en: 'Today', zh: '今日' },
            month: { en: 'This month', zh: '本月' },
          },
        },
        {
          id: 'metric',
          label: { en: 'Metric', zh: '指标' },
          type: 'select',
          options: ['cost', 'tokens'],
          optionLabels: {
            cost: { en: 'Spend', zh: '消费' },
            tokens: { en: 'Tokens', zh: 'Tokens' },
          },
        },
        { id: 'keyId', label: { en: 'Key ID', zh: 'Key 标识' }, type: 'text' },
      ],
    },
  ],
  sourceKey(def) {
    if (def.interface === 'balance') return 'dsh:balance'
    if (def.interface === 'usage') {
      const fields = def.fields ?? {}
      const keyId = typeof fields.keyId === 'string' ? fields.keyId.trim() : ''
      return `dsh:usage:${fields.scope ?? 'account'}:${fields.window ?? 'today'}:${fields.metric ?? 'cost'}:${keyId}`
    }
    return `dsh:${def.fields?.field ?? 'version'}`
  },
  async read(defs, env, signal) {
    const map = new Map()
    const known = new Set(['balance', 'info', 'usage'])
    const unknown = defs.filter(def => !known.has(def.interface))
    if (unknown.length > 0) absorb(unconfigured(unknown, 'unknown-readout', Date.now()), map)
    const knownDefs = defs.filter(def => known.has(def.interface))
    const balanceDefs = knownDefs.filter(def => def.interface === 'balance')
    const usageDefs = knownDefs.filter(def => def.interface === 'usage')
    const runtimeDefs = knownDefs.filter(def => def.interface === 'info')
    if (balanceDefs.length > 0) await readBalance(balanceDefs, env, map)
    if (usageDefs.length > 0) await readUsage(usageDefs, env, map, signal)
    if (runtimeDefs.length > 0) readRuntime(runtimeDefs, env, map)
    return map
  },
}
