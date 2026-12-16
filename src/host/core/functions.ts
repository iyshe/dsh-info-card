/** Whitelisted function registry: pure functions, host functions and signers. */
import * as pure from './functions.pure.ts'
import { hostFunctions } from './functions.host.ts'
import { signers } from './signers.ts'

const NUMBER = 'number'
const TEXT = 'text'
const BOOLEAN = 'boolean'
const TIME = 'time'

function record(fields) {
  return { type: 'record', fields }
}

function optional(name, type) {
  return { name, type, optional: true }
}

function field(name, type) {
  return { name, type }
}

function invalid(message) {
  throw Object.assign(new Error(message), { code: 'invalid-value' })
}

/** @type {Record<string, import('./types.ts').FunctionSpec>} */
const SPECS = {
  formatTime: {
    id: 'formatTime',
    kind: 'pure',
    volatile: false,
    label: { en: 'Format time', zh: '格式化时间' },
    inputs: [
      { name: 'value', label: { en: 'Value', zh: '时间值' }, type: 'text', required: true },
      { name: 'format', label: { en: 'Format', zh: '格式' }, type: 'text', default: 'HH:mm' },
    ],
    output: TEXT,
    run: args => pure.formatTime(args.value, args.format ?? 'HH:mm'),
    cacheKey: args => `formatTime:${JSON.stringify([args.value, args.format])}`,
  },
  now: {
    id: 'now',
    kind: 'pure',
    volatile: false,
    label: { en: 'Now', zh: '当前时间' },
    inputs: [],
    output: TIME,
    run: () => pure.now(),
    cacheKey: () => 'now',
  },
  md5: {
    id: 'md5',
    kind: 'pure',
    volatile: false,
    label: { en: 'MD5', zh: 'MD5' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '内容' }, type: 'text', required: true }],
    output: TEXT,
    run: args => pure.md5(args.value),
    cacheKey: args => `md5:${JSON.stringify(args.value)}`,
  },
  sha256: {
    id: 'sha256',
    kind: 'pure',
    volatile: false,
    label: { en: 'SHA-256', zh: 'SHA-256' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '内容' }, type: 'text', required: true }],
    output: TEXT,
    run: args => pure.sha256(args.value),
    cacheKey: args => `sha256:${JSON.stringify(args.value)}`,
  },
  hmac: {
    id: 'hmac',
    kind: 'pure',
    volatile: false,
    label: { en: 'HMAC', zh: 'HMAC' },
    inputs: [
      { name: 'key', label: { en: 'Key', zh: '密钥' }, type: 'text', required: true },
      { name: 'value', label: { en: 'Value', zh: '内容' }, type: 'text', required: true },
      { name: 'algorithm', label: { en: 'Algorithm', zh: '算法' }, type: 'text', options: ['sha256', 'sha1', 'md5'], default: 'sha256' },
    ],
    output: TEXT,
    run: args => pure.hmac(args.key, args.value, args.algorithm ?? 'sha256'),
    cacheKey: args => `hmac:${JSON.stringify([args.key, args.value, args.algorithm])}`,
  },
  base64: {
    id: 'base64',
    kind: 'pure',
    volatile: false,
    label: { en: 'Base64', zh: 'Base64' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '内容' }, type: 'text', required: true }],
    output: TEXT,
    run: args => pure.base64(args.value),
    cacheKey: args => `base64:${JSON.stringify(args.value)}`,
  },
  urlencode: {
    id: 'urlencode',
    kind: 'pure',
    volatile: false,
    label: { en: 'URL encode', zh: 'URL 编码' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '内容' }, type: 'text', required: true }],
    output: TEXT,
    run: args => pure.urlencode(args.value),
    cacheKey: args => `urlencode:${JSON.stringify(args.value)}`,
  },
  sort: {
    id: 'sort',
    kind: 'pure',
    volatile: false,
    label: { en: 'Sort', zh: '排序' },
    inputs: [{ name: 'value', label: { en: 'Values', zh: '列表' }, type: 'text', required: true, help: { en: 'Comma separated', zh: '逗号分隔' } }],
    output: TEXT,
    run: args => pure.sort(args.value).join(','),
    cacheKey: args => `sort:${JSON.stringify(args.value)}`,
  },
  join: {
    id: 'join',
    kind: 'pure',
    volatile: false,
    label: { en: 'Join', zh: '拼接' },
    inputs: [
      { name: 'value', label: { en: 'Values', zh: '列表' }, type: 'text', required: true, help: { en: 'Comma separated', zh: '逗号分隔' } },
      { name: 'separator', label: { en: 'Separator', zh: '分隔符' }, type: 'text', default: ',' },
    ],
    output: TEXT,
    run: args => pure.join(args.value, args.separator ?? ','),
    cacheKey: args => `join:${JSON.stringify([args.value, args.separator])}`,
  },
  sum: {
    id: 'sum',
    kind: 'pure',
    volatile: false,
    label: { en: 'Sum', zh: '求和' },
    inputs: [
      { name: 'a', label: { en: 'A', zh: '数值 A' }, type: 'number', required: true },
      { name: 'b', label: { en: 'B', zh: '数值 B' }, type: 'number', required: true },
      { name: 'rest', label: { en: 'More', zh: '更多数值' }, type: 'number', rest: true },
    ],
    output: NUMBER,
    run: args => pure.sum([args.a, args.b, ...(Array.isArray(args.rest) ? args.rest : [])].filter(value => value !== undefined)),
    cacheKey: args => `sum:${JSON.stringify([args.a, args.b, args.rest ?? []])}`,
  },
  randomInt: {
    id: 'randomInt',
    kind: 'pure',
    volatile: true,
    label: { en: 'Random integer', zh: '随机整数' },
    inputs: [
      { name: 'min', label: { en: 'Min', zh: '最小值' }, type: 'number', required: true },
      { name: 'max', label: { en: 'Max', zh: '最大值' }, type: 'number', required: true },
    ],
    output: NUMBER,
    run: args => pure.randomInt(args.min, args.max),
  },
  number: {
    id: 'number',
    kind: 'pure',
    volatile: false,
    label: { en: 'To number', zh: '转为数字' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '值' }, type: 'any', required: true }],
    output: NUMBER,
    run: args => {
      const number = pure.toNumber(args.value)
      if (number === undefined) invalid('the value is not a number')
      return number
    },
    cacheKey: args => `number:${JSON.stringify(args.value)}`,
  },
  text: {
    id: 'text',
    kind: 'pure',
    volatile: false,
    label: { en: 'To text', zh: '转为文本' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '值' }, type: 'any', required: true }],
    output: TEXT,
    run: args => pure.toText(args.value),
    cacheKey: args => `text:${JSON.stringify(args.value)}`,
  },
  boolean: {
    id: 'boolean',
    kind: 'pure',
    volatile: false,
    label: { en: 'To boolean', zh: '转为布尔' },
    inputs: [{ name: 'value', label: { en: 'Value', zh: '值' }, type: 'any', required: true }],
    output: BOOLEAN,
    run: args => {
      const value = pure.toBoolean(args.value)
      if (value === undefined) invalid('the value is not a boolean')
      return value
    },
    cacheKey: args => `boolean:${JSON.stringify(args.value)}`,
  },
  getIp: {
    id: 'getIp',
    kind: 'host',
    volatile: false,
    label: { en: 'Public IP', zh: '公网 IP' },
    inputs: [],
    output: TEXT,
    run: (_args, ctx) => hostFunctions.getIp(ctx),
    cacheKey: () => 'getIp',
  },
  ipToLocation: {
    id: 'ipToLocation',
    kind: 'host',
    volatile: false,
    label: { en: 'IP location', zh: 'IP 定位' },
    inputs: [],
    output: TEXT,
    run: (_args, ctx) => hostFunctions.ipToLocation(ctx),
    cacheKey: () => 'ipToLocation',
  },
  hostInfo: {
    id: 'hostInfo',
    kind: 'host',
    volatile: false,
    label: { en: 'Host information', zh: '宿主信息' },
    inputs: [{
      name: 'field',
      label: { en: 'Field', zh: '字段' },
      type: 'text',
      options: ['version', 'profile', 'home', 'uptime', 'memory', 'node', 'electron', 'hostname', 'localIp', 'os', 'timezone'],
      default: 'version',
    }],
    output: TEXT,
    run: (args, ctx) => hostFunctions.hostInfo(ctx, args),
    cacheKey: args => `hostInfo:${args.field ?? 'version'}`,
  },
  systemUsage: {
    id: 'systemUsage',
    kind: 'host',
    volatile: false,
    label: { en: 'System usage', zh: '系统使用率' },
    inputs: [{
      name: 'field',
      label: { en: 'Field', zh: '字段' },
      type: 'text',
      options: ['cpu', 'memory'],
      default: 'cpu',
    }],
    output: NUMBER,
    run: (args, ctx) => hostFunctions.systemUsage(ctx, args),
    cacheKey: args => `systemUsage:${args.field ?? 'cpu'}`,
  },
  dshBalance: {
    id: 'dshBalance',
    kind: 'host',
    volatile: false,
    label: { en: 'Account balance', zh: '账户余额' },
    inputs: [{ name: 'includeBonus', label: { en: 'Include bonus credit', zh: '显示赠送余额' }, type: 'boolean', default: true }],
    output: record([field('value', NUMBER), optional('currency', TEXT), optional('link', TEXT), optional('note', TEXT)]),
    run: (args, ctx) => hostFunctions.dshBalance(ctx, args),
    cacheKey: () => 'dshBalance',
  },
  dshUsage: {
    id: 'dshUsage',
    kind: 'host',
    volatile: false,
    label: { en: 'Account usage', zh: '账户用量' },
    inputs: [
      { name: 'scope', label: { en: 'Scope', zh: '范围' }, type: 'text', options: ['account', 'dsh', 'key'], default: 'account' },
      { name: 'window', label: { en: 'Window', zh: '时间范围' }, type: 'text', options: ['today', 'month'], default: 'today' },
      { name: 'metric', label: { en: 'Metric', zh: '指标' }, type: 'text', options: ['cost', 'tokens'], default: 'cost' },
      { name: 'keyId', label: { en: 'Key ID', zh: 'Key 标识' }, type: 'text' },
    ],
    output: record([field('value', NUMBER), optional('currency', TEXT)]),
    run: (args, ctx) => hostFunctions.dshUsage(ctx, args),
    cacheKey: args => `dshUsage:${args.scope ?? 'account'}:${args.window ?? 'today'}:${args.metric ?? 'cost'}:${args.keyId ?? ''}`,
  },
  weather: {
    id: 'weather',
    kind: 'host',
    volatile: false,
    deprecated: true,
    label: { en: 'Weather', zh: '天气' },
    inputs: [
      { name: 'city', label: { en: 'City', zh: '城市' }, type: 'text', required: true },
      {
        name: 'metric',
        label: { en: 'Metric', zh: '指标' },
        type: 'text',
        options: ['current-temp', 'feels-like', 'humidity', 'wind', 'condition', 'today-range', 'tomorrow-range'],
        default: 'current-temp',
      },
    ],
    output: TEXT,
    cacheKey: args => `weather:${String(args.city ?? '').trim().toLowerCase()}`,
  },
  arkUsage: {
    id: 'arkUsage',
    kind: 'host',
    volatile: false,
    platformScoped: true,
    needsParams: ['region', 'accessKeyId', 'secretAccessKey'],
    label: { en: 'Coding Plan usage', zh: 'Coding Plan 用量' },
    inputs: [
      {
        name: 'window',
        label: { en: 'Window', zh: '窗口' },
        type: 'text',
        options: ['session', 'weekly', 'monthly'],
        default: 'session',
      },
      { name: 'measure', label: { en: 'Measure', zh: '度量' }, type: 'text', options: ['used', 'remaining'], default: 'used' },
    ],
    output: record([field('value', NUMBER), field('limit', NUMBER), optional('resetsAt', TIME)]),
    run: (args, ctx) => hostFunctions.arkUsage(ctx, args),
    cacheKey: args => `arkUsage:${args.window ?? 'session'}:${args.measure ?? 'used'}`,
  },
  githubStars: {
    id: 'githubStars',
    kind: 'host',
    volatile: false,
    label: { en: 'GitHub stars', zh: 'GitHub Star 数' },
    inputs: [{
      name: 'repo',
      label: { en: 'Repository path', zh: '仓库路径' },
      type: 'text',
      required: true,
      help: { en: 'Use /owner/repo', zh: '格式为 /{owner}/{repo}' },
    }],
    output: NUMBER,
    run: (args, ctx) => hostFunctions.githubStars(ctx, args),
    cacheKey: args => `githubStars:${String(args.repo ?? '').trim()}`,
  },
  githubWatchers: {
    id: 'githubWatchers',
    kind: 'host',
    volatile: false,
    label: { en: 'GitHub watchers', zh: 'GitHub Watch 数' },
    inputs: [{
      name: 'repo',
      label: { en: 'Repository path', zh: '仓库路径' },
      type: 'text',
      required: true,
      help: { en: 'Use /owner/repo', zh: '格式为 /{owner}/{repo}' },
    }],
    output: NUMBER,
    run: (args, ctx) => hostFunctions.githubWatchers(ctx, args),
    cacheKey: args => `githubWatchers:${String(args.repo ?? '').trim()}`,
  },
  githubForks: {
    id: 'githubForks',
    kind: 'host',
    volatile: false,
    label: { en: 'GitHub forks', zh: 'GitHub Fork 数' },
    inputs: [{
      name: 'repo',
      label: { en: 'Repository path', zh: '仓库路径' },
      type: 'text',
      required: true,
      help: { en: 'Use /owner/repo', zh: '格式为 /{owner}/{repo}' },
    }],
    output: NUMBER,
    run: (args, ctx) => hostFunctions.githubForks(ctx, args),
    cacheKey: args => `githubForks:${String(args.repo ?? '').trim()}`,
  },
}

export const FUNCTION_IDS = Object.keys(SPECS)
export const SIGNER_IDS = Object.keys(signers)

/** @param {string} id @returns {import('./types.ts').FunctionSpec|undefined} */
export function functionSpec(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SPECS, id) ? SPECS[id] : undefined
}

/** @param {string} id @returns {boolean} */
export function isKnownFunction(id) {
  return functionSpec(id) !== undefined
}

/**
 * Normalize positional or named arguments into the declared input names.
 * Rest inputs collect their remaining positional values as an array.
 * @param {import('./types.ts').FunctionSpec} spec
 * @param {any} input
 */
export function normalizeArgs(spec, input) {
  const inputs = spec.inputs ?? []
  const args = {}
  if (Array.isArray(input)) {
    for (let index = 0; index < inputs.length; index++) {
      const param = inputs[index]
      if (param.rest === true) {
        args[param.name] = input.slice(index)
        break
      }
      if (index < input.length) args[param.name] = input[index]
    }
    return args
  }
  if (input !== null && typeof input === 'object') {
    for (const param of inputs) {
      if (input[param.name] === undefined) continue
      if (param.rest === true) {
        args[param.name] = Array.isArray(input[param.name]) ? input[param.name] : [input[param.name]]
      } else {
        args[param.name] = input[param.name]
      }
    }
  }
  return args
}

/**
 * Invoke one whitelisted function with already-resolved arguments.
 * @param {string} id
 * @param {any} input
 * @param {Record<string, any>} ctx
 */
export async function invokeFunction(id, input, ctx = {}) {
  const spec = functionSpec(id)
  if (spec === undefined) {
    const error: any = new Error(`unknown function: ${String(id)}`)
    error.code = 'unknown-function'
    throw error
  }
  const args = normalizeArgs(spec, input)
  for (const param of spec.inputs ?? []) {
    if (param.rest === true) continue
    if (param.required === true && args[param.name] === undefined) {
      const error: any = new Error(`function argument is required: ${param.name}`)
      error.code = 'missing-arg'
      error.unconfigured = true
      throw error
    }
  }
  return spec.run(args, ctx)
}

/** @param {string} scheme @returns {boolean} */
export function isKnownSigner(scheme) {
  return typeof scheme === 'string' && Object.prototype.hasOwnProperty.call(signers, scheme)
}

export { signers }
