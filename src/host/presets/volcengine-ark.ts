/**
 * Volcengine Ark adapter: the Coding Plan's 5-hour, weekly and monthly windows,
 * read from the account's control plane with an IAM AccessKey ID / Secret.
 *
 * The adapter is a *platform type*: it declares the connection contract the New
 * Platform dialog renders and `validatePlatform` enforces, and materializes one
 * preset per stored platform. Wins are read from `GetCodingPlanUsage` on
 * `open.volcengineapi.com`; the ARK inference API key is a data-plane
 * credential and is never sent here.
 */
import { parseArkUsage, ARK_LEVELS } from '../core/ark-usage.ts'
import { finalizeMetric } from '../core/extract.ts'
import { safeFetchJsonWithStatus } from '../core/fetch-guard.ts'
import { canonicalQuery, signVolcRequest } from '../core/volc-sign.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

export const VOLCENGINE_ARK_ID = 'volcengine-ark'
const BASE_URL = 'https://open.volcengineapi.com'
const ACTION = 'GetCodingPlanUsage'
const VERSION = '2024-01-01'
const SERVICE = 'ark'
const DEFAULT_REGION = 'cn-beijing'

/** The connection contract and readouts, shared by the editor and the validator. */
export const volcengineArkPlatformType = {
  id: VOLCENGINE_ARK_ID,
  adapter: VOLCENGINE_ARK_ID,
  label: { en: 'Volcengine Ark', zh: '火山方舟' },
  docs: { en: 'Coding Plan usage', zh: 'Coding Plan 用量' },
  connection: {
    baseUrl: BASE_URL,
    auth: { type: 'secret', secretRefPattern: 'IC_{id}' },
    fields: [
      {
        id: 'region',
        label: { en: 'Region', zh: '区域' },
        type: 'select',
        target: 'param',
        required: true,
        options: ['cn-beijing'],
        default: DEFAULT_REGION,
        help: { en: 'Control-plane region; v1 reads cn-beijing.', zh: '管控层区域；当前只读取 cn-beijing。' },
      },
      {
        id: 'accessKeyId',
        label: { en: 'AccessKey ID', zh: 'AccessKey ID' },
        type: 'text',
        target: 'param',
        required: true,
        help: { en: 'IAM access key with Ark read permission, not the ARK API key.', zh: '拥有方舟只读权限的 IAM AccessKey，不是 ARK API Key。' },
      },
      {
        id: 'secretAccessKey',
        label: { en: 'SecretAccessKey', zh: 'SecretAccessKey' },
        type: 'secret',
        target: 'secret',
        required: true,
        help: { en: 'Written to the host credential service; only its reference is stored.', zh: '写入宿主凭证服务，平台只保存引用。' },
      },
    ],
    fixed: [
      { label: { en: 'Signing', zh: '签名' }, value: 'Volcengine V4' },
      { label: { en: 'Action', zh: '操作' }, value: ACTION },
      { label: { en: 'Version', zh: '版本' }, value: VERSION },
    ],
  },
  interfaces: [
    {
      id: 'coding-plan',
      label: { en: 'Coding Plan usage', zh: 'Coding Plan 用量' },
      capability: 'quota',
      status: 'ready',
      shaped: true,
      defaults: {
        format: { kind: 'percent' },
        display: { type: 'bar', options: { showReset: true } },
      },
      fields: [
        {
          id: 'window',
          label: { en: 'Window', zh: '窗口' },
          type: 'select',
          options: [...ARK_LEVELS],
          optionLabels: {
            session: { en: '5 hours', zh: '5 小时' },
            weekly: { en: 'This week', zh: '本周' },
            monthly: { en: 'This month', zh: '本月' },
          },
        },
        {
          id: 'measure',
          label: { en: 'Measure', zh: '度量' },
          type: 'select',
          options: ['used', 'remaining'],
          optionLabels: {
            used: { en: 'Used', zh: '已用' },
            remaining: { en: 'Remaining', zh: '剩余' },
          },
        },
      ],
    },
  ],
}

/** @param {Record<string, any>} platform @returns {Record<string, string>} */
function paramValues(platform) {
  const values: Record<string, string> = {}
  for (const param of platform?.params ?? []) {
    if (param?.value !== undefined && param.value !== '') values[param.key] = param.value
  }
  return values
}

/**
 * The AK, region and Secret this platform can read with.
 * @param {Record<string, any>} platform
 * @param {Record<string, any>} env
 * @returns {Promise<{region: string, accessKeyId?: string, secretAccessKey?: string}>}
 */
async function connectionState(platform, env) {
  const values: Record<string, string> = paramValues(platform)
  const region = typeof values.region === 'string' && values.region !== '' ? values.region : DEFAULT_REGION
  const accessKeyId = typeof values.accessKeyId === 'string' && values.accessKeyId !== '' ? values.accessKeyId : undefined
  const ref = platform?.auth?.secretRef
  let secretAccessKey
  if (typeof ref === 'string' && ref !== '') {
    try {
      const value = await env.resolveCredential?.(ref)
      secretAccessKey = typeof value === 'string' && value !== '' ? value : undefined
    } catch {
      secretAccessKey = undefined
    }
  }
  return { region, accessKeyId, secretAccessKey }
}

/**
 * One signed `GetCodingPlanUsage` request, keeping a JSON error envelope.
 * @param {{region: string, accessKeyId: string, secretAccessKey: string}} state
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 */
function requestUsage(state, env, signal) {
  const query = { Action: ACTION, Version: VERSION }
  const body = '{}'
  const headers = signVolcRequest({
    ak: state.accessKeyId,
    sk: state.secretAccessKey,
    region: state.region,
    service: SERVICE,
    method: 'POST',
    path: '/',
    query,
    body,
    now: new Date(),
  })
  return safeFetchJsonWithStatus({
    url: `${BASE_URL}/?${canonicalQuery(query)}`,
    method: 'POST',
    headers: { ...headers, accept: 'application/json' },
    body,
    timeoutMs: env.fetchPolicy?.timeoutMs,
    maxBytes: env.fetchPolicy?.maxResponseBytes,
    allowHttp: env.fetchPolicy?.allowHttp,
    signal,
    fetchImpl: env.fetchImpl,
    lookupImpl: env.lookupImpl,
  })
}

/**
 * Read every window once and shape each definition from the same reply.
 * @param {Array<Record<string, any>>} defs
 * @param {Record<string, any>} env
 * @param {Record<string, any>} platform
 * @param {AbortSignal} [signal]
 */
async function readArk(defs, env, platform, signal) {
  const at = Date.now()
  const readouts = new Set(volcengineArkPlatformType.interfaces.map(entry => entry.id))
  const valid = defs.filter(def => readouts.has(def.interface))
  const map = new Map()
  for (const def of defs.filter(def => !readouts.has(def.interface))) {
    map.set(def.id, blank(def, 'unconfigured', at, { reason: 'unknown-readout' }))
  }
  if (valid.length === 0) return map
  /** @param {Map<string, any>} produced */
  const finish = produced => {
    for (const [id, metric] of produced) map.set(id, metric)
    return map
  }

  const state = await connectionState(platform, env)
  if (state.accessKeyId === undefined || state.secretAccessKey === undefined) {
    return finish(unconfigured(valid, 'no-credentials', at))
  }
  let response
  try {
    response = await requestUsage(state, env, signal)
  } catch (error) {
    return finish(failed(valid, { code: error.code ?? 'ark-request-failed', message: error.message ?? 'request failed' }, at))
  }
  const parsed = parseArkUsage(response.json)
  if (parsed.error !== undefined) return finish(failed(valid, parsed.error, at))
  if (response.status >= 300) {
    return finish(failed(valid, { code: `ark-http-${response.status}`, message: `control plane returned HTTP ${response.status}` }, at))
  }
  if (parsed.windows.length === 0) return finish(unconfigured(valid, 'no-plan', at))

  const byLevel = new Map(parsed.windows.map(window => [window.level, window]))
  for (const def of valid) {
    const level = String(def.fields?.window ?? 'session')
    const window = byLevel.get(level)
    if (window === undefined) {
      map.set(def.id, blank(def, 'unconfigured', at, { reason: 'no-window' }))
      continue
    }
    const remaining = def.fields?.measure === 'remaining'
    const value = remaining ? Math.max(0, Math.min(100, 100 - window.percent)) : window.percent
    try {
      map.set(def.id, finalizeMetric(def, { value, limit: 100, resetsAt: window.resetsAt }, at))
    } catch (error) {
      map.set(def.id, blank(def, 'error', at, { error: { code: error.code ?? 'invalid-value', message: error.message ?? 'value is not numeric' } }))
    }
  }
  return map
}

/**
 * Materialize one stored Ark platform into the preset contract.
 * @param {Record<string, any>} platform
 * @returns {import('./types.ts').Preset}
 */
export function createVolcengineArkPreset(platform) {
  return {
    id: platform.id,
    label: { en: platform.label ?? platform.id, zh: platform.label ?? platform.id },
    builtin: false,
    kind: 'adapter',
    adapter: VOLCENGINE_ARK_ID,
    platform,
    status: 'ready',
    interfaces: volcengineArkPlatformType.interfaces,
    sourceKey() {
      return `ark:${platform.id}:coding-plan`
    },
    async read(defs, env, signal) {
      return readArk(defs, env, platform, signal)
    },
    async probe(def, env, signal) {
      const metric = (await readArk([def], env, platform, signal)).get(def.id)
      if (metric === undefined) {
        return { status: 'error', error: { code: 'ark-probe-failed', message: 'the adapter returned no value' } }
      }
      return {
        status: metric.status === 'ok' ? 'ok' : metric.status === 'unconfigured' ? 'unconfigured' : 'error',
        metric,
        error: metric.error,
      }
    },
    async statusHook(env) {
      const state = await connectionState(platform, env)
      return state.accessKeyId !== undefined && state.secretAccessKey !== undefined ? 'ready' : 'missing-credentials'
    },
  }
}
