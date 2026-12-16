/** Host functions: local facts, account session reads and curated HTTP capabilities. */
import { readFileSync } from 'node:fs'
import { cpus, freemem, hostname, networkInterfaces, totalmem } from 'node:os'
import { join } from 'node:path'
import { aggregateCost, aggregateTokens, parseUsageEnvelope, usageWindow } from './deepseek-usage.ts'
import { parseArkUsage } from './ark-usage.ts'
import { canonicalQuery, signVolcRequest } from './volc-sign.ts'
import { formatCurrency } from './format.ts'
import { safeFetchJson, safeFetchJsonWithStatus } from './fetch-guard.ts'

const DEEPSEEK_USAGE = 'https://platform.deepseek.com/usage'
const DEFAULT_ORIGIN = 'https://platform.deepseek.com'
const ARK_BASE_URL = 'https://open.volcengineapi.com'
const ARK_ACTION = 'GetCodingPlanUsage'
const ARK_VERSION = '2024-01-01'
const ARK_SERVICE = 'ark'
const DEFAULT_ARK_REGION = 'cn-beijing'
const GITHUB_API_BASE = 'https://api.github.com'
const GITHUB_API_VERSION = '2022-11-28'
const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9._-]+$/

const PUBLIC_IP_PROVIDERS = [
  'https://api64.ipify.org?format=json',
  'https://ipinfo.io/json',
  'https://api.ipify.org?format=json',
]
const LOCATION_PROVIDERS = ['https://ipinfo.io/json', 'https://ipwho.is/']

/** An error that the read path maps to `unconfigured` instead of `error`. */
function fail(code, message, unconfigured = false) {
  const error: any = new Error(message)
  error.code = code
  error.unconfigured = unconfigured
  throw error
}

function cacheOf(ctx) {
  if (ctx.env.fnCache === undefined || !(ctx.env.fnCache instanceof Map)) ctx.env.fnCache = new Map()
  return ctx.env.fnCache
}

/** @param {unknown} family */
function isIpv4Family(family) {
  return family === 'IPv4' || family === 4
}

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

/** @param {number} seconds @returns {string} */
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

/** @param {Record<string, any>} env */
function runtimeFacts(env) {
  const override = env?.dsh ?? {}
  const scope = {
    env: env?.processEnv ?? process.env,
    argv: env?.argv ?? process.argv,
    resourcesPath: env?.resourcesPath ?? (process as any).resourcesPath,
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
    hostname: hostname(),
    platform: process.platform,
    arch: process.arch,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    homedir: scope.env.USERPROFILE ?? scope.env.HOME ?? '',
  }
}

/** @param {unknown} env */
function publicIpOf(env) {
  for (const interfaces of Object.values(env?.networkInterfaces ?? networkInterfaces()) as any[]) {
    for (const entry of interfaces ?? []) {
      if (entry.internal !== true && isIpv4Family(entry.family)) return entry.address
    }
  }
  return undefined
}

/** @param {Record<string, any>} ctx */
async function getPublicIp(ctx) {
  const cache = cacheOf(ctx)
  if (cache.has('getIp')) return cache.get('getIp')
  const env = ctx.env
  let lastError: any
  for (const url of PUBLIC_IP_PROVIDERS) {
    try {
      const raw = await safeFetchJson({
        url,
        timeoutMs: env.fetchPolicy?.timeoutMs,
        maxBytes: 4096,
        allowHttp: env.fetchPolicy?.allowHttp,
        signal: ctx.signal,
        fetchImpl: env.fetchImpl,
        lookupImpl: env.lookupImpl,
      })
      const ip = raw !== null && typeof raw === 'object' && typeof raw.ip === 'string' ? raw.ip.trim() : undefined
      if (ip !== undefined && ip !== '') {
        cache.set('getIp', ip)
        return ip
      }
      lastError = { code: 'invalid-ip-response', message: 'IP lookup returned no address' }
    } catch (error) {
      lastError = { code: error.code ?? 'ip-lookup-failed', message: error.message ?? 'IP lookup failed' }
    }
  }
  fail(lastError?.code ?? 'ip-lookup-failed', lastError?.message ?? 'IP lookup failed')
}

/** @param {Record<string, any>} ctx */
async function getLocation(ctx) {
  const cache = cacheOf(ctx)
  if (cache.has('ipToLocation')) return cache.get('ipToLocation')
  const env = ctx.env
  let lastError: any
  for (const url of LOCATION_PROVIDERS) {
    try {
      const raw = await safeFetchJson({
        url,
        timeoutMs: env.fetchPolicy?.timeoutMs,
        maxBytes: 4096,
        allowHttp: env.fetchPolicy?.allowHttp,
        signal: ctx.signal,
        fetchImpl: env.fetchImpl,
        lookupImpl: env.lookupImpl,
      })
      const city = raw !== null && typeof raw === 'object' && typeof raw.city === 'string' ? raw.city.trim() : ''
      if (city !== '') {
        cache.set('ipToLocation', city)
        return city
      }
      lastError = { code: 'invalid-location-response', message: 'location lookup returned no city' }
    } catch (error) {
      lastError = { code: error.code ?? 'location-lookup-failed', message: error.message ?? 'location lookup failed' }
    }
  }
  fail(lastError?.code ?? 'location-lookup-failed', lastError?.message ?? 'location lookup failed')
}

/**
 * Account wallet balance from the host session.
 * @param {Record<string, any>} ctx
 * @param {{ includeBonus?: boolean }} [fields]
 */
async function dshBalance(ctx, fields: any = {}) {
  const cache = cacheOf(ctx)
  const key = 'dshBalance'
  if (cache.has(key)) return cache.get(key)
  const account = ctx.env.getAccount?.()
  if (account === undefined) fail('account-service-missing', 'the host account service is unavailable', true)
  let state: any
  try {
    state = await account.getState()
  } catch {
    fail('account-state-failed', 'account state failed')
  }
  const link = state?.links?.usageUrl ?? DEEPSEEK_USAGE
  if (state === undefined || state === null || state.status !== 'credential-stored') fail('signed-out', 'the host account is not signed in', true)
  let balance: any
  try {
    balance = await account.getBalance(ctx.env.accountMetadata())
  } catch {
    fail('account-read-failed', 'account balance failed')
  }
  if (balance === null || balance === undefined) fail('signed-out', 'the host account is not signed in', true)
  if (balance.status === 'failed') fail('balance-failed', 'platform balance query failed')
  const wallets = Array.isArray(balance.value) ? balance.value : []
  const bonus = Array.isArray(balance.bonusWallets) ? balance.bonusWallets : []
  const wallet = wallets.find(entry => entry.currency === 'CNY') ?? wallets[0]
  if (wallet === undefined) fail('no-wallet', 'no wallet in the response')
  const positiveBonus = bonus.filter(entry => Number(entry.balance) > 0)
  const note = positiveBonus.length === 0
    ? undefined
    : `赠 ${positiveBonus.map(entry => formatCurrency(entry.balance, entry.currency === 'USD' ? '$' : '¥')).join(' · ')}`
  const result = {
    value: wallet.balance,
    currency: wallet.currency,
    link,
    ...(fields.includeBonus === false || note === undefined ? {} : { note }),
  }
  cache.set(key, result)
  return result
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
async function dshUsage(ctx, fields: any = {}) {
  const scope = fields?.scope === 'dsh' || fields?.scope === 'key' ? fields.scope : 'account'
  const window = fields?.window === 'month' ? 'month' : 'today'
  const metric = fields?.metric === 'tokens' ? 'tokens' : 'cost'
  const keyId = typeof fields?.keyId === 'string' ? fields.keyId.trim() : ''
  const cache = cacheOf(ctx)
  const cacheKey = `dshUsage:${scope}:${window}:${metric}:${keyId}`
  if (cache.has(cacheKey)) return cache.get(cacheKey)
  if (scope === 'key' && keyId === '') fail('missing-key', 'a key scope needs a key id', true)
  let session: any
  try {
    session = await ctx.env.getPlatformSession?.()
  } catch {
    session = undefined
  }
  if (session === null || session === undefined || typeof session.token !== 'string' || session.token === '') {
    fail('signed-out', 'the host account is not signed in', true)
  }
  const offset = ctx.env.accountMetadata?.().timezoneOffsetSeconds ?? -new Date().getTimezoneOffset() * 60
  const range = usageWindow(Date.now(), offset, window)
  const origin = typeof session.origin === 'string' && session.origin !== '' ? session.origin : DEFAULT_ORIGIN
  const target = new URL(`/api/v0/usage/by_api_key/${metric === 'tokens' ? 'amount' : 'cost'}`, origin)
  target.searchParams.set('start', String(range.start))
  target.searchParams.set('end', String(range.end))
  target.searchParams.set('tz', String(range.tz))
  let payload: any
  try {
    payload = await safeFetchJson({
      url: target.href,
      method: 'GET',
      headers: { ...(session.requestHeaders ?? {}), 'x-dsh-auth-token': session.token },
      timeoutMs: ctx.env.fetchPolicy?.timeoutMs,
      maxBytes: ctx.env.fetchPolicy?.maxResponseBytes,
      allowHttp: ctx.env.fetchPolicy?.allowHttp,
      signal: ctx.signal,
      fetchImpl: ctx.env.fetchImpl,
      lookupImpl: ctx.env.lookupImpl,
    })
  } catch (error) {
    fail(error.code ?? 'usage-request-failed', error.message ?? 'usage request failed')
  }
  const parsed = parseUsageEnvelope(payload)
  if (parsed.error !== undefined) {
    if (parsed.error.code === 'not-signed-in' || parsed.error.code === 'token-invalid') {
      fail('signed-out', 'the host account is not signed in', true)
    }
    fail(parsed.error.code ?? 'usage-failed', parsed.error.message ?? 'usage failed')
  }
  const aggregate: any = metric === 'tokens'
    ? aggregateTokens(parsed.data, scope, keyId)
    : aggregateCost(parsed.data, scope, keyId)
  const result = metric === 'tokens' ? { value: aggregate.value } : { value: aggregate.value, currency: aggregate.currency }
  cache.set(cacheKey, result)
  return result
}

/** @param {unknown} value */
function textOf(value) {
  if (value === undefined || value === null || value === '') return '—'
  return String(value)
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
function hostInfo(ctx, fields: any = {}) {
  const field = typeof fields.field === 'string' ? fields.field : 'version'
  const facts = runtimeFacts(ctx.env)
  if (field === 'uptime') return formatDuration(Number(facts.uptime) || 0)
  if (field === 'memory') return formatMegabytes(Number(facts.memory) || 0)
  if (field === 'localIp') {
    const address = publicIpOf(ctx.env)
    if (address === undefined) fail('no-local-address', 'no non-loopback IPv4 address')
    return address
  }
  return textOf(facts[field])
}

const CPU_SAMPLE_WINDOW_MS = 200
const CPU_MIN_WINDOW_MS = 1000
const CPU_MAX_WINDOW_MS = 60_000

function usageError(code, message) {
  const error: any = new Error(message)
  error.code = code
  return error
}

function abortedCpuSample(signal) {
  const error = usageError('cpu-sample-aborted', 'CPU usage sampling was cancelled')
  if (signal?.reason !== undefined) error.cause = signal.reason
  return error
}

function readCpuTimes() {
  const list = cpus()
  if (!Array.isArray(list) || list.length === 0) throw usageError('cpu-unavailable', 'no CPU counters are available')
  let idle = 0
  let total = 0
  for (const entry of list) {
    const times = entry?.times
    if (times === null || times === undefined || typeof times !== 'object') {
      throw usageError('cpu-unavailable', 'CPU counters are unavailable')
    }
    let entryTotal = 0
    for (const key of ['user', 'nice', 'sys', 'idle', 'irq']) {
      const value = times[key]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw usageError('cpu-unavailable', 'CPU counters are invalid')
      }
      entryTotal += value
    }
    idle += times.idle
    total += entryTotal
  }
  if (!Number.isFinite(idle) || !Number.isFinite(total) || total <= 0) {
    throw usageError('cpu-unavailable', 'CPU counters are unavailable')
  }
  return { idle, total }
}

function readMemoryFacts() {
  const total = totalmem()
  const free = freemem()
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) {
    throw usageError('memory-unavailable', 'system memory total is unavailable')
  }
  if (typeof free !== 'number' || !Number.isFinite(free) || free < 0) {
    throw usageError('memory-unavailable', 'system free memory is unavailable')
  }
  return { total, free }
}

function cpuUsageBetween(before, after) {
  const total = after.total - before.total
  const idle = after.idle - before.idle
  if (!Number.isFinite(total) || !Number.isFinite(idle) || total <= 0) {
    throw usageError('cpu-sample-unavailable', 'CPU counters did not advance')
  }
  const usage = 1 - idle / total
  if (!Number.isFinite(usage)) throw usageError('cpu-sample-unavailable', 'CPU usage could not be computed')
  return Math.max(0, Math.min(1, usage))
}

function memoryUsageOf(facts) {
  const total = facts?.total
  const free = facts?.free
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) {
    throw usageError('memory-unavailable', 'system memory total is unavailable')
  }
  if (typeof free !== 'number' || !Number.isFinite(free) || free < 0) {
    throw usageError('memory-unavailable', 'system free memory is unavailable')
  }
  return Math.max(0, Math.min(1, (total - Math.min(total, free)) / total))
}

function waitForCpuSample(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortedCpuSample(signal))
      return
    }
    let timer: ReturnType<typeof setTimeout>
    function cleanup() {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
    }
    function onAbort() {
      cleanup()
      reject(abortedCpuSample(signal))
    }
    timer = setTimeout(() => {
      cleanup()
      resolve(undefined)
    }, ms)
    signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

/**
 * Sample whole-machine usage ratios. Normal calls reuse the previous CPU
 * counters so a five-second refresh reports the average over that interval;
 * the first call and abnormal gaps use a short window instead.
 */
export function createSystemUsageSampler(options: any = {}) {
  const readCpu = options.readCpuTimes ?? readCpuTimes
  const readMemory = options.readMemory ?? readMemoryFacts
  const now = options.now ?? (() => Date.now())
  const wait = options.wait ?? waitForCpuSample
  const sampleWindowMs = options.sampleWindowMs ?? CPU_SAMPLE_WINDOW_MS
  const minWindowMs = options.minWindowMs ?? CPU_MIN_WINDOW_MS
  const maxWindowMs = options.maxWindowMs ?? CPU_MAX_WINDOW_MS
  let baseline: { idle: number, total: number, at: number } | null = null
  let pending: Promise<number> | null = null

  async function sampleCpu(signal) {
    if (signal?.aborted === true) throw abortedCpuSample(signal)
    const before = readCpu()
    const at = now()
    if (baseline !== null) {
      const elapsed = at - baseline.at
      if (elapsed >= minWindowMs && elapsed <= maxWindowMs) {
        const usage = cpuUsageBetween(baseline, before)
        baseline = { ...before, at }
        return usage
      }
    }
    await wait(sampleWindowMs, signal)
    const after = readCpu()
    const usage = cpuUsageBetween(before, after)
    baseline = { ...after, at: now() }
    return usage
  }

  return {
    async cpu(signal) {
      if (pending !== null) return await pending
      pending = sampleCpu(signal).finally(() => { pending = null })
      return await pending
    },
    memory() {
      return memoryUsageOf(readMemory())
    },
  }
}

let fallbackUsageSampler: ReturnType<typeof createSystemUsageSampler> | undefined

function usageSamplerOf(env) {
  if (env?.systemUsage !== undefined && env.systemUsage !== null) return env.systemUsage
  if (fallbackUsageSampler === undefined) fallbackUsageSampler = createSystemUsageSampler()
  return fallbackUsageSampler
}

async function systemUsage(ctx, fields: any = {}) {
  const sampler = usageSamplerOf(ctx.env)
  if (fields.field === 'memory') return sampler.memory()
  return await sampler.cpu(ctx.signal)
}

/**
 * One signed `GetCodingPlanUsage` request, shared by the three window items.
 * @param {Record<string, any>} ctx
 */
async function arkUsageResult(ctx) {
  const cache = cacheOf(ctx)
  const cacheKey = `arkUsage:${ctx.platform?.id ?? 'ark'}`
  if (cache.has(cacheKey)) return await cache.get(cacheKey)
  const pending = (async () => {
    const values = ctx.values ?? {}
    const accessKeyId = typeof values.accessKeyId === 'string' ? values.accessKeyId : ''
    const secretAccessKey = typeof values.secretAccessKey === 'string' ? values.secretAccessKey : ''
    const region = typeof values.region === 'string' && values.region !== '' ? values.region : DEFAULT_ARK_REGION
    if (accessKeyId === '' || secretAccessKey === '') fail('missing-credentials', 'AccessKey ID and SecretAccessKey are required', true)
    const query = { Action: ARK_ACTION, Version: ARK_VERSION }
    const body = '{}'
    let headers: any
    try {
      headers = signVolcRequest({
        ak: accessKeyId,
        sk: secretAccessKey,
        region,
        service: ARK_SERVICE,
        method: 'POST',
        path: '/',
        query,
        body,
        now: new Date(),
      })
    } catch (error) {
      fail('ark-signature', error.message ?? 'signing failed')
    }
    let response: any
    try {
      response = await safeFetchJsonWithStatus({
        url: `${ARK_BASE_URL}/?${canonicalQuery(query)}`,
        method: 'POST',
        headers: { ...headers, accept: 'application/json' },
        body,
        timeoutMs: ctx.env.fetchPolicy?.timeoutMs,
        maxBytes: ctx.env.fetchPolicy?.maxResponseBytes,
        allowHttp: ctx.env.fetchPolicy?.allowHttp,
        signal: ctx.signal,
        fetchImpl: ctx.env.fetchImpl,
        lookupImpl: ctx.env.lookupImpl,
      })
    } catch (error) {
      fail(error.code ?? 'ark-request-failed', error.message ?? 'request failed')
    }
    const parsed = parseArkUsage(response.json)
    if (parsed.error !== undefined) fail(parsed.error.code ?? 'ark-error', parsed.error.message ?? 'control plane error')
    if (response.status >= 300) fail(`ark-http-${response.status}`, `control plane returned HTTP ${response.status}`)
    if (parsed.windows.length === 0) fail('no-plan', 'this account has no Coding Plan', true)
    return parsed.windows
  })()
  cache.set(cacheKey, pending)
  try {
    const windows = await pending
    cache.set(cacheKey, windows)
    return windows
  } catch (error) {
    if (cache.get(cacheKey) === pending) cache.delete(cacheKey)
    throw error
  }
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
async function arkUsage(ctx, fields: any = {}) {
  const windows = await arkUsageResult(ctx)
  const level = typeof fields.window === 'string' && fields.window !== '' ? fields.window : 'session'
  const window = windows.find(entry => entry.level === level)
  if (window === undefined) fail('no-window', `this account reports no ${level} window`, true)
  const remaining = fields.measure === 'remaining'
  const value = remaining ? Math.max(0, Math.min(100, 100 - window.percent)) : window.percent
  return { value, limit: 100, resetsAt: window.resetsAt }
}

/** Normalize `/{owner}/{repo}` or `owner/repo` into the fixed GitHub API target. */
function githubRepoOf(input) {
  if (typeof input !== 'string') fail('invalid-repo', 'repository path must be a string')
  const text = input.trim()
  if (text === '') fail('invalid-repo', 'repository path is required')
  const body = text.startsWith('/') ? text.slice(1) : text
  if (body.includes('?') || body.includes('#') || body.includes('%')) {
    fail('invalid-repo', 'repository path must not contain query, fragment or escape characters')
  }
  const segments = body.split('/')
  if (segments.length !== 2) fail('invalid-repo', 'repository path must be /{owner}/{repo}')
  const [owner, repo] = segments
  if (owner === '' || repo === '' || owner.length > 39 || repo.length > 100) {
    fail('invalid-repo', 'repository path must be /{owner}/{repo}')
  }
  if (!GITHUB_OWNER_PATTERN.test(owner)) fail('invalid-repo', 'repository owner is not valid')
  if (!GITHUB_REPO_PATTERN.test(repo) || repo === '.' || repo === '..') {
    fail('invalid-repo', 'repository name is not valid')
  }
  return {
    key: `${owner}/${repo}`,
    url: `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  }
}

/**
 * One GET per repository in a refresh wave, shared by the three GitHub helpers.
 * @param {Record<string, any>} ctx
 * @param {unknown} rawRepo
 */
function githubRepoData(ctx, rawRepo) {
  const repo = githubRepoOf(rawRepo)
  const cache = cacheOf(ctx)
  const key = `githubRepo:${repo.key}`
  if (cache.has(key)) return cache.get(key)
  const pending = (async () => {
    let response: any
    try {
      response = await safeFetchJsonWithStatus({
        url: repo.url,
        method: 'GET',
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': GITHUB_API_VERSION,
          'user-agent': 'dsh-info-card',
        },
        timeoutMs: ctx.env.fetchPolicy?.timeoutMs,
        maxBytes: ctx.env.fetchPolicy?.maxResponseBytes,
        allowHttp: ctx.env.fetchPolicy?.allowHttp,
        signal: ctx.signal,
        fetchImpl: ctx.env.fetchImpl,
        lookupImpl: ctx.env.lookupImpl,
      })
    } catch (error) {
      fail(error.code ?? 'github-request-failed', error.message ?? 'GitHub request failed')
    }
    if (response.status === 404) fail('github-not-found', `GitHub repository not found: ${repo.key}`)
    if (response.status === 403) fail('github-forbidden', 'GitHub returned HTTP 403 (rate limit or permission)')
    if (response.status >= 300) fail(`github-http-${response.status}`, `GitHub returned HTTP ${response.status}`)
    const body = response.json
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      fail('github-invalid-response', 'GitHub returned an unexpected response')
    }
    const counts: any = {}
    for (const field of ['stargazers_count', 'watchers_count', 'forks_count']) {
      const value = body[field]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        fail('github-invalid-response', `GitHub response has no numeric ${field}`)
      }
      counts[field] = value
    }
    return counts
  })()
  cache.set(key, pending)
  return pending.then(value => {
    cache.set(key, value)
    return value
  }, error => {
    if (cache.get(key) === pending) cache.delete(key)
    throw error
  })
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
async function githubStars(ctx, fields: any = {}) {
  const data = await githubRepoData(ctx, fields.repo)
  return data.stargazers_count
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
async function githubWatchers(ctx, fields: any = {}) {
  const data = await githubRepoData(ctx, fields.repo)
  return data.watchers_count
}

/** @param {Record<string, any>} ctx @param {Record<string, any>} fields */
async function githubForks(ctx, fields: any = {}) {
  const data = await githubRepoData(ctx, fields.repo)
  return data.forks_count
}

export const hostFunctions = {
  getIp: getPublicIp,
  ipToLocation: getLocation,
  hostInfo,
  systemUsage,
  dshBalance,
  dshUsage,
  arkUsage,
  githubStars,
  githubWatchers,
  githubForks,
}
