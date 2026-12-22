/** Localized documentation for the client editor's ctx model. */
import { SYSTEM_FIELD_KEYS } from './script-context.ts'

const COPY = {
  members: {
    params: { en: 'Current platform parameters (awaitable)', zh: '当前平台参数（可 await）' },
    platforms: { en: 'Other platform parameters (awaitable)', zh: '其他平台参数（可 await）' },
    env: { en: 'Environment variables', zh: '环境变量' },
    system: { en: 'System and DSH information (awaitable)', zh: '系统与 DSH 信息（可 await）' },
    request: { en: 'request(options) → parsed JSON', zh: 'request(options) → 解析后的 JSON', kind: 'function' },
    util: { en: 'Utility tools', zh: '工具函数' },
    integration: { en: 'Third-party platform integrations', zh: '三方平台集成' },
    'util.format': { en: 'Formatting helpers', zh: '文本格式化助手' },
    'util.regex': { en: 'Regular expression helpers (synchronous)', zh: '正则表达式助手（同步）' },
    'util.regex.test': { en: 'test(text: text, pattern: text, flags: text?) → boolean', zh: 'test(text: text, pattern: text, flags: text?) → 是否匹配（布尔值）', kind: 'function' },
    'util.regex.match': { en: 'match(text: text, pattern: text, flags: text?) → first match, or ""', zh: 'match(text: text, pattern: text, flags: text?) → 首个匹配，无匹配时为 ""', kind: 'function' },
    'util.regex.matchAll': { en: 'matchAll(text: text, pattern: text, flags: text?) → every match', zh: 'matchAll(text: text, pattern: text, flags: text?) → 全部匹配', kind: 'function' },
    'util.regex.groups': { en: 'groups(text: text, pattern: text, flags: text?) → named groups of the first match', zh: 'groups(text: text, pattern: text, flags: text?) → 首个匹配的命名分组', kind: 'function' },
    'util.regex.replace': { en: 'replace(text: text, pattern: text, replacement: text, flags: text?) → replaced text', zh: 'replace(text: text, pattern: text, replacement: text, flags: text?) → 替换后的文本', kind: 'function' },
    'util.regex.split': { en: 'split(text: text, pattern: text, flags: text?) → split parts', zh: 'split(text: text, pattern: text, flags: text?) → 分割结果', kind: 'function' },
    'util.regex.numbers': { en: 'numbers(text: text) → number[] from text (signs, decimals, thousands, exponents)', zh: 'numbers(text: text) → 从文本提取的数字数组（支持正负号、小数、千分位与科学计数法）', kind: 'function' },
    'util.regex.escape': { en: 'escape(text: text) → text escaped for literal regex use', zh: 'escape(text: text) → 转义为可字面匹配的正则文本', kind: 'function' },
    'util.error': { en: 'error(name, message) → Error with name/code', zh: 'error(name, message) → 带 name/code 的 Error', kind: 'function' },
    'util.maybeNumber': { en: 'maybeNumber(value) → number or undefined', zh: 'maybeNumber(value) → number 或 undefined', kind: 'function' },
    'util.extract': { en: 'extract(root, segments, path) → extracted value', zh: 'extract(root, segments, path) → 提取值', kind: 'function' },
    'util.requireParam': { en: 'requireParam(name) → required parameter value', zh: 'requireParam(name) → 必填参数值', kind: 'function' },
    'util.requireEnv': { en: 'requireEnv(name) → required environment variable', zh: 'requireEnv(name) → 必填环境变量', kind: 'function' },
    'integration.ark': { en: 'Volcengine Ark integration helpers', zh: '火山方舟集成助手' },
    'integration.dsh': { en: 'DSH account integration helpers', zh: 'DSH 账号集成助手' },
    'integration.github': { en: 'GitHub repository integrations', zh: 'GitHub 仓库集成' },
  },
  system: {
    ip: { en: 'Public IP address', zh: '公网 IP 地址' },
    location: { en: 'City resolved from public IP', zh: '公网 IP 对应的城市' },
    hostname: { en: 'Host name', zh: '主机名' },
    localIp: { en: 'First non-loopback IPv4 address', zh: '首个非回环 IPv4 地址' },
    os: { en: 'Operating system', zh: '操作系统' },
    timezone: { en: 'Local time zone', zh: '本地时区' },
    version: { en: 'Running DSH version', zh: '正在运行的 DSH 版本' },
    profile: { en: 'Running DSH profile', zh: '运行中的 DSH profile' },
    home: { en: 'Install directory', zh: '安装目录' },
    uptime: { en: 'Process uptime', zh: '进程运行时长' },
    memory: { en: 'Process memory usage', zh: '进程内存占用' },
    cpuUsage: { en: 'Whole-machine CPU usage ratio (0..1)', zh: '整机 CPU 使用率（0..1）' },
    memoryUsage: { en: 'Whole-machine used memory / total memory ratio (0..1)', zh: '整机已用内存占总内存的比例（0..1）' },
    node: { en: 'Node.js version', zh: 'Node 版本' },
    electron: { en: 'Electron version', zh: 'Electron 版本' },
    locale: { en: 'Interface locale', zh: '界面语言' },
  },
  requestOptions: {
    method: { en: 'HTTP method (GET or POST)', zh: 'HTTP 方法（GET 或 POST）' },
    url: { en: 'Absolute request URL', zh: '绝对请求地址' },
    headers: { en: 'Request headers object', zh: '请求头对象' },
    query: { en: 'Query parameters object', zh: '查询参数对象' },
    body: { en: 'Request body (object or string)', zh: '请求体（对象或字符串）' },
    acceptTextJson: { en: 'Accept JSON returned as text/plain', zh: '接受以 text/plain 返回的 JSON' },
    sign: { en: 'Signing options: { scheme, credentials, options }', zh: '签名选项：{ scheme, credentials, options }' },
  },
  formatHelpers: {
    currency: { en: 'currency(value, symbol?) → currency text', zh: 'currency(value, symbol?) → 货币文本' },
    compact: { en: 'compact(value) → compact number text', zh: 'compact(value) → 紧凑数字文本' },
    percent: { en: 'percent(value, decimals?) → percentage text', zh: 'percent(value, decimals?) → 百分比文本' },
    template: { en: 'template(text, fields) → text with {value}/{limit}', zh: 'template(text, fields) → 填充 {value}/{limit} 的文本' },
  },
  colors: {
    default: { en: 'Display form default color', zh: '展示形式的默认色' },
    primary: { en: 'Brand primary color', zh: '品牌主色' },
    secondary: { en: 'Secondary label color', zh: '次要文字色' },
    danger: { en: 'Error color', zh: '错误色' },
    warn: { en: 'Warning color', zh: '警告色' },
    success: { en: 'Success color', zh: '成功色' },
  },
  nodeCapabilities: {
    require: { en: 'require(id) → module loaded from the Node script directory', zh: 'require(id) → 从 Node 脚本目录加载模块', kind: 'function' },
    import: { en: 'import(id) → Promise of an ESM module', zh: 'import(id) → ESM 模块的 Promise', kind: 'function' },
    process: { en: 'The live Node process object', zh: '当前 Node process 对象' },
    Buffer: { en: 'The Node Buffer constructor', zh: 'Node Buffer 构造器' },
    fetch: { en: 'Native Node fetch', zh: 'Node 原生 fetch' },
    setTimeout: { en: 'Native Node timer', zh: 'Node 原生定时器' },
    setInterval: { en: 'Native Node interval timer', zh: 'Node 原生循环定时器' },
    console: { en: 'Native Node console', zh: 'Node 原生 console' },
    URL: { en: 'Native Node URL', zh: 'Node 原生 URL' },
    TextEncoder: { en: 'Native Node TextEncoder', zh: 'Node 原生 TextEncoder' },
    TextDecoder: { en: 'Native Node TextDecoder', zh: 'Node 原生 TextDecoder' },
    AbortController: { en: 'Native Node AbortController', zh: 'Node 原生 AbortController' },
  },
  nodeModules: {
    'node:child_process': { en: 'Child processes', zh: '子进程' },
    'node:crypto': { en: 'Cryptography', zh: '加密' },
    'node:dns': { en: 'DNS lookup', zh: 'DNS 查询' },
    'node:events': { en: 'Event emitters', zh: '事件' },
    'node:fs': { en: 'File system', zh: '文件系统' },
    'node:fs/promises': { en: 'File system promises', zh: '文件系统 Promise API' },
    'node:http': { en: 'HTTP requests and servers', zh: 'HTTP 请求与服务器' },
    'node:https': { en: 'HTTPS requests and servers', zh: 'HTTPS 请求与服务器' },
    'node:net': { en: 'TCP sockets', zh: 'TCP 套接字' },
    'node:os': { en: 'Operating system facts', zh: '操作系统信息' },
    'node:path': { en: 'Path utilities', zh: '路径工具' },
    'node:stream': { en: 'Streams', zh: '流' },
    'node:timers': { en: 'Timers', zh: '定时器' },
    'node:url': { en: 'URL utilities', zh: 'URL 工具' },
    'node:util': { en: 'Node utilities', zh: 'Node 工具' },
    'node:worker_threads': { en: 'Worker threads', zh: '工作线程' },
    'node:zlib': { en: 'Compression', zh: '压缩' },
  },
}

function pick(locale) {
  return String(locale ?? '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function entry(value, language) {
  return value[language]
}

/** @param {string} [locale] */
export function scriptApiCatalog(locale = 'en') {
  const language = pick(locale)
  const members = Object.entries(COPY.members).map(([name, value]) => ({
    name: `ctx.${name}`,
    kind: (value as any).kind ?? 'property',
    detail: entry(value, language),
  }))
  return {
    members,
    systemFields: SYSTEM_FIELD_KEYS.map(name => ({
      name,
      detail: entry(COPY.system[name] ?? { en: name, zh: name }, language),
    })),
    requestOptions: Object.entries(COPY.requestOptions).map(([name, value]) => ({
      name,
      detail: entry(value, language),
    })),
    formatHelpers: Object.entries(COPY.formatHelpers).map(([name, value]) => ({
      name,
      detail: entry(value, language),
    })),
    colors: Object.entries(COPY.colors).map(([name, value]) => ({
      name,
      detail: entry(value, language),
    })),
    nodeCapabilities: Object.entries(COPY.nodeCapabilities).map(([name, value]) => ({
      name,
      kind: (value as any).kind ?? 'property',
      detail: entry(value, language),
    })),
    nodeModules: Object.entries(COPY.nodeModules).map(([name, value]) => ({
      name,
      detail: entry(value, language),
    })),
  }
}
