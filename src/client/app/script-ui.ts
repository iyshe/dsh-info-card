/** Pure editor model helpers: ctx completions, hover docs and call signatures. */

function functionTypeText(type) {
  if (typeof type === 'string') return type
  if (type === null || typeof type !== 'object') return 'any'
  if (type.type === 'record') {
    const entries = Array.isArray(type.fields)
      ? type.fields.map(field => `${field?.name ?? 'field'}: ${functionTypeText(field?.type)}`)
      : Object.entries(type.fields ?? {}).map(([name, field]) => `${name}: ${functionTypeText(field)}`)
    return `{ ${entries.join(', ')} }`
  }
  return String(type.type ?? 'any')
}

export function functionSignature(fn, prefix = undefined) {
  const inputs = (fn?.inputs ?? []).map(input => (
    `${input.rest === true ? '...' : ''}${input.name}${input.required === true ? '' : '?'}: ${functionTypeText(input.type)}`
  ))
  const api = typeof prefix === 'string'
    ? `${prefix}${fn?.id ?? 'function'}`
    : functionPath(fn)
  return `${api}(${inputs.join(', ')}) → ${functionTypeText(fn?.output ?? { type: 'any' })}`
}

function platformParams(platform) {
  return (platform?.params ?? [])
    .filter(param => typeof param?.key === 'string' && param.key !== '')
    .map(param => ({
      key: param.key,
      label: typeof param.label === 'string' && param.label !== '' ? param.label : param.key,
      type: param.type ?? 'text',
      help: typeof param.help === 'string' ? param.help : undefined,
    }))
}

function draftPlatformOf(draft) {
  if (draft === null || draft === undefined || typeof draft.id !== 'string' || draft.id === '') return undefined
  return {
    id: draft.id,
    label: typeof draft.label === 'string' && draft.label !== '' ? draft.label : draft.id,
    params: (draft.params ?? [])
      .filter(param => typeof param?.key === 'string' && param.key.trim() !== '')
      .map(param => ({
        key: param.key.trim(),
        label: typeof param.label === 'string' && param.label !== '' ? param.label : param.key.trim(),
        type: param.type ?? 'text',
        env: param.env,
      })),
  }
}

export function buildScriptModel({ definitions, platformId, draftPlatform = undefined }) {
  const override = draftPlatformOf(draftPlatform)
  const platforms = (definitions?.platforms ?? []).map(platform => (
    override !== undefined && platform.id === override.id ? { ...platform, params: override.params } : platform
  ))
  if (override !== undefined && !platforms.some(platform => platform.id === override.id)) platforms.push(override)
  const scriptApi = definitions?.scriptApi ?? {}
  const env = new Map()
  for (const platform of platforms) {
    for (const param of platformParams(platform)) {
      if (param.type !== 'env') continue
      const name = platform?.params?.find(entry => entry.key === param.key)?.env
      if (typeof name === 'string' && name !== '' && !env.has(name)) {
        env.set(name, { label: param.label, platform: typeof platform.label === 'string' ? platform.label : platform.id })
      }
    }
  }
  return {
    functions: definitions?.functions ?? [],
    platforms,
    env,
    scriptApi,
    currentPlatform: platforms.find(platform => platform.id === platformId),
    platformId,
  }
}

function memberByName(model, name) {
  return (model?.scriptApi?.members ?? []).find(member => member?.name === `ctx.${name}`)
}

function functionPath(fn) {
  return typeof fn?.path === 'string' && fn.path !== '' ? fn.path : `ctx.${fn?.id ?? 'function'}`
}

function functionItem(fn) {
  const parts = functionPath(fn).split('.')
  return {
    kind: 'function',
    label: parts[parts.length - 1] ?? fn.id,
    detail: functionSignature(fn),
    info: fn.label ?? fn.id,
  }
}

function paramItems(platform) {
  return platformParams(platform).map(param => ({
    kind: 'param',
    label: param.key,
    detail: `${param.label} · ${param.type}`,
    info: param.help ?? '',
  }))
}

function item(name, detail, kind = 'member', info = '') {
  return { kind, label: name, detail: detail ?? '', info }
}

function namespaceCompletion(model, segments, prefix, start) {
  const items = []
  const prefixPath = segments.join('.')
  for (const member of model?.scriptApi?.members ?? []) {
    if (typeof member?.name !== 'string' || !member.name.startsWith(`${prefixPath}.`)) continue
    const rest = member.name.slice(prefixPath.length + 1)
    if (!/^[A-Za-z_$][\w$]*$/.test(rest) || !rest.startsWith(prefix)) continue
    items.push(item(rest, member.detail, member.kind === 'function' ? 'function' : 'member'))
  }
  for (const fn of model?.functions ?? []) {
    const parts = functionPath(fn).split('.')
    if (parts.length !== segments.length + 1) continue
    if (!segments.every((part, index) => parts[index] === part)) continue
    const leaf = parts[parts.length - 1]
    if (!leaf.startsWith(prefix)) continue
    items.push(functionItem(fn))
  }
  return items.length === 0 ? null : { from: start, items }
}

function findFunction(model, segments) {
  const path = `ctx.${segments.slice(1).join('.')}`
  return (model?.functions ?? []).find(entry => functionPath(entry) === path)
}

const LOCAL_MEMBERS = {
  string: {
    properties: ['length'],
    methods: [
      'at', 'charAt', 'charCodeAt', 'codePointAt', 'concat', 'endsWith', 'includes', 'indexOf',
      'lastIndexOf', 'localeCompare', 'match', 'matchAll', 'normalize', 'padEnd', 'padStart',
      'repeat', 'replace', 'replaceAll', 'search', 'slice', 'split', 'startsWith', 'substring',
      'toLocaleLowerCase', 'toLocaleUpperCase', 'toLowerCase', 'toString', 'toUpperCase', 'trim',
      'trimEnd', 'trimStart', 'valueOf',
    ],
  },
  number: {
    properties: [],
    methods: ['toExponential', 'toFixed', 'toLocaleString', 'toPrecision', 'toString', 'valueOf'],
  },
  boolean: {
    properties: [],
    methods: ['toString', 'valueOf'],
  },
  array: {
    properties: ['length'],
    methods: [
      'at', 'concat', 'copyWithin', 'entries', 'every', 'fill', 'filter', 'find', 'findIndex',
      'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'keys', 'lastIndexOf', 'map',
      'pop', 'push', 'reduce', 'reduceRight', 'reverse', 'shift', 'slice', 'some', 'sort',
      'splice', 'toLocaleString', 'toString', 'unshift', 'values',
    ],
  },
  object: {
    properties: [],
    methods: ['hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'],
  },
  function: {
    properties: ['length', 'name'],
    methods: ['apply', 'bind', 'call', 'toString', 'valueOf'],
  },
}

function inferLocalType(text, pos, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const declaration = new RegExp(`\\b(?:let|const|var)\\s+${escaped}\\s*=\\s*([^;\\n]+)`, 'g')
  let found
  for (const match of text.matchAll(declaration)) {
    if ((match.index ?? 0) >= pos) break
    found = match[1].trim()
  }
  if (found === undefined) return undefined
  if (/^["'`]/.test(found) || /^(?:new\s+)?String\s*\(/.test(found) || /^JSON\.stringify\s*\(/.test(found)) return 'string'
  if (/^[+-]?(?:\d|\.\d)/.test(found) || /^(?:Number|parseInt|parseFloat)\s*\(/.test(found) || /^Math\./.test(found)) return 'number'
  if (/^(?:true|false)\b/.test(found) || /^Boolean\s*\(/.test(found)) return 'boolean'
  if (/^\[/.test(found) || /^(?:new\s+)?Array\s*\(/.test(found) || /^Array\.from\s*\(/.test(found)) return 'array'
  if (/^\{/.test(found) || /^new\s+Object\s*\(/.test(found)) return 'object'
  if (/^(?:async\s+)?function\b/.test(found) || /=>/.test(found)) return 'function'
  return undefined
}

function localMemberItems(text, pos, base, prefix, start) {
  const member = /([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(base)
  if (member === null) return null
  const type = inferLocalType(text, pos, member[1])
  const members = type === undefined ? undefined : LOCAL_MEMBERS[type]
  if (members === undefined) return null
  const items = [
    ...members.properties.map(name => item(name, type, 'property')),
    ...members.methods.map(name => item(name, type, 'function')),
  ].filter(entry => entry.label.startsWith(prefix))
  return items.length === 0 ? null : { from: start, items }
}

function requestOptionCompletion(text, pos, model) {
  const before = text.slice(0, pos)
  const match = /ctx\s*\.\s*request\s*\(\s*\{/.exec(before)
  if (match === null) return null
  const tail = before.slice(match.index + match[0].length)
  let depth = 1
  for (const ch of tail) {
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
  }
  if (depth <= 0) return null
  const word = /([A-Za-z_$][\w$]*)$/.exec(before)
  const prefix = word?.[1] ?? ''
  const from = pos - prefix.length
  const items = (model?.scriptApi?.requestOptions ?? [])
    .filter(option => option.name.startsWith(prefix))
    .map(option => ({ kind: 'option', label: option.name, detail: option.detail, apply: `${option.name}: ` }))
  return items.length === 0 ? null : { from, items }
}

function prefixAt(text, pos) {
  let start = pos
  while (start > 0 && /[A-Za-z0-9_$]/.test(text[start - 1])) start -= 1
  return { start, prefix: text.slice(start, pos), base: text.slice(0, start) }
}

export function completionAt(text, pos, model) {
  if (model === null || model === undefined) return null
  const before = text.slice(0, pos)
  const nodeModuleCall = /(?:^|[^A-Za-z0-9_$])node\s*\.\s*(?:require|import)\s*\(\s*(["'])([^"']*)$/.exec(before)
  if (nodeModuleCall !== null) {
    const prefix = nodeModuleCall[2]
    const from = pos - prefix.length
    const items = (model?.scriptApi?.nodeModules ?? [])
      .filter(entry => typeof entry?.name === 'string' && entry.name.startsWith(prefix))
      .map(entry => item(entry.name, entry.detail, 'module'))
    return items.length === 0 ? null : { from, items }
  }
  const bracket = /ctx\s*\.\s*platforms\s*\[\s*(["'])([^"']*)$/.exec(text.slice(0, pos))
  if (bracket !== null) {
    const quote = bracket[1]
    const prefix = bracket[2]
    const from = pos - prefix.length
    const items = (model.platforms ?? [])
      .filter(platform => typeof platform?.id === 'string' && platform.id.startsWith(prefix))
      .map(platform => ({
        kind: 'platform',
        label: platform.id,
        detail: typeof platform.label === 'string' ? platform.label : platform.id,
        apply: `${platform.id}${quote}]`,
      }))
    return items.length === 0 ? null : { from, items }
  }
  const request = requestOptionCompletion(text, pos, model)
  if (request !== null) return request

  const { start, prefix, base } = prefixAt(text, pos)
  const tail = '(?:^|[^A-Za-z0-9_$])'
  if (new RegExp(`${tail}ctx\\s*\\.\\s*platforms\\s*\\.\\s*$`).test(base)) {
    const items = (model.platforms ?? [])
      .filter(platform => typeof platform?.id === 'string' && /^[A-Za-z_$][\w$]*$/.test(platform.id) && platform.id.startsWith(prefix))
      .map(platform => ({
        kind: 'platform',
        label: platform.id,
        detail: typeof platform.label === 'string' ? platform.label : platform.id,
      }))
    return items.length === 0 ? null : { from: start, items }
  }
  const platformParamsMatch = new RegExp(`${tail}ctx\\s*\\.\\s*platforms\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*\\.\\s*params\\s*\\.\\s*$`).exec(base)
  const platformParamsBracket = /(?:^|[^A-Za-z0-9_$])ctx\s*\.\s*platforms\s*\[\s*(["'])([^"']+)\1\s*\]\s*\.\s*params\s*\.\s*$/.exec(base)
  if (platformParamsMatch !== null || platformParamsBracket !== null) {
    const platformId = platformParamsMatch?.[1] ?? platformParamsBracket?.[2]
    const platform = (model.platforms ?? []).find(entry => entry.id === platformId)
    if (platform === undefined) return null
    const items = paramItems(platform).filter(entry => entry.label.startsWith(prefix))
    return items.length === 0 ? null : { from: start, items }
  }
  if (new RegExp(`${tail}ctx\\s*\\.\\s*params\\s*\\.\\s*$`).test(base)) {
    const items = paramItems(model.currentPlatform).filter(entry => entry.label.startsWith(prefix))
    return items.length === 0 ? null : { from: start, items }
  }
  if (new RegExp(`${tail}ctx\\s*\\.\\s*env\\s*\\.\\s*$`).test(base)) {
    const items = [...(model.env ?? new Map()).entries()]
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, info]) => item(name, `${info.label} · ${info.platform}`, 'env'))
    return items.length === 0 ? null : { from: start, items }
  }
  if (new RegExp(`${tail}ctx\\s*\\.\\s*system\\s*\\.\\s*$`).test(base)) {
    const items = (model.scriptApi.systemFields ?? [])
      .filter(field => typeof field?.name === 'string' && field.name.startsWith(prefix))
      .map(field => item(field.name, field.detail, 'system'))
    return items.length === 0 ? null : { from: start, items }
  }
  if (new RegExp(`${tail}ctx\\s*\\.\\s*util\\s*\\.\\s*format\\s*\\.\\s*$`).test(base)) {
    const items = (model.scriptApi.formatHelpers ?? [])
      .filter(helper => typeof helper?.name === 'string' && helper.name.startsWith(prefix))
      .map(helper => item(helper.name, helper.detail, 'function'))
    return items.length === 0 ? null : { from: start, items }
  }
  const namespaced = /(?:^|[^A-Za-z0-9_$])ctx((?:\s*\.\s*[A-Za-z_$][\w$]*)+)\s*\.\s*$/.exec(base)
  if (namespaced !== null) {
    const names = namespaced[1].split('.').map(part => part.trim()).filter(Boolean)
    if (names[0] === 'util' || names[0] === 'integration') {
      const completion = namespaceCompletion(model, ['ctx', ...names], prefix, start)
      if (completion !== null) return completion
    }
  }
  if (new RegExp(`${tail}ctx\\s*\\.\\s*$`).test(base)) {
    return namespaceCompletion(model, ['ctx'], prefix, start)
  }
  if (new RegExp(`${tail}node\\s*\\.\\s*$`).test(base)) {
    const items = (model?.scriptApi?.nodeCapabilities ?? [])
      .filter(entry => typeof entry?.name === 'string' && entry.name.startsWith(prefix))
      .map(entry => item(entry.name, entry.detail, entry.kind === 'function' ? 'function' : 'member'))
    return items.length === 0 ? null : { from: start, items }
  }
  const local = localMemberItems(text, pos, base, prefix, start)
  if (local !== null) return local
  return null
}

function parseExpressionPath(expression) {
  if (typeof expression !== 'string' || !expression.startsWith('ctx')) return undefined
  const segments = ['ctx']
  let rest = expression.slice(3)
  while (rest.trim() !== '') {
    rest = rest.trimStart()
    if (rest.startsWith('.')) {
      rest = rest.slice(1).trimStart()
      const part = /^[A-Za-z_$][\w$]*/.exec(rest)
      if (part === null) return undefined
      segments.push(part[0])
      rest = rest.slice(part[0].length)
      continue
    }
    if (rest.startsWith('[')) {
      const part = /^\[\s*(["'])([^"']*)\1\s*\]/.exec(rest)
      if (part === null) return undefined
      segments.push(part[2])
      rest = rest.slice(part[0].length)
      continue
    }
    return undefined
  }
  return segments
}

function parameterDocumentation(model, platformId, key) {
  const platform = (model.platforms ?? []).find(entry => entry.id === platformId)
  if (platform === undefined) return undefined
  const param = platformParams(platform).find(entry => entry.key === key)
  if (param === undefined) return undefined
  return {
    title: `ctx.platforms["${platformId}"].params.${key}`,
    signature: `${param.label}: ${param.type}`,
    docs: param.help ?? '',
  }
}

function functionDocumentation(fn) {
  if (fn === undefined) return undefined
  const inputs = (fn.inputs ?? []).map(input => `${input.name}: ${functionTypeText(input.type)}${input.required === true ? '' : '?'}`).join(', ')
  const help = (fn.inputs ?? []).map(input => input.help).filter(Boolean).join(' · ')
  return {
    title: functionPath(fn),
    signature: `(${inputs}) → ${functionTypeText(fn.output ?? { type: 'any' })}`,
    docs: `${fn.label ?? fn.id}${help === '' ? '' : ` · ${help}`}`,
  }
}

function hoverForPath(segments, model) {
  if (segments[0] !== 'ctx' || segments.length === 1) return undefined
  const fn = findFunction(model, segments)
  if (fn !== undefined) return functionDocumentation(fn)
  const pathName = segments.slice(1).join('.')
  const member = memberByName(model, pathName)
  if (member !== undefined) {
    return { title: `ctx.${pathName}`, signature: '', docs: member.detail }
  }
  if (segments[1] === 'params' && segments.length === 3) {
    return parameterDocumentation(model, model.platformId ?? model.currentPlatform?.id, segments[2])
  }
  if (segments[1] === 'platforms') {
    if (segments.length === 3) {
      const platform = (model.platforms ?? []).find(entry => entry.id === segments[2])
      return platform === undefined ? undefined : {
        title: `ctx.platforms["${segments[2]}"]`,
        signature: typeof platform.label === 'string' ? platform.label : segments[2],
        docs: 'Platform parameters',
      }
    }
    if (segments.length === 5 && segments[3] === 'params') return parameterDocumentation(model, segments[2], segments[4])
  }
  if (segments[1] === 'env' && segments.length === 3) {
    const info = (model.env ?? new Map()).get(segments[2])
    return {
      title: `ctx.env.${segments[2]}`,
      signature: info === undefined ? 'environment variable' : info.label,
      docs: info === undefined ? '' : info.platform,
    }
  }
  if (segments[1] === 'system' && segments.length === 3) {
    const field = (model.scriptApi.systemFields ?? []).find(entry => entry.name === segments[2])
    return { title: `ctx.system.${segments[2]}`, signature: '', docs: field?.detail ?? '' }
  }
  if (segments[1] === 'util' && segments[2] === 'format' && segments.length === 4) {
    const helper = (model.scriptApi.formatHelpers ?? []).find(entry => entry.name === segments[3])
    return helper === undefined ? undefined : { title: `ctx.util.format.${segments[3]}`, signature: '', docs: helper.detail }
  }
  return undefined
}

export function hoverAt(text, pos, model) {
  if (typeof text !== 'string' || model === null || model === undefined) return undefined
  const expression = /(^|[^A-Za-z0-9_$])(ctx(?:\s*\.\s*[A-Za-z_$][\w$]*|\[\s*["'][^"']*["']\s*\])+)/g
  for (const match of text.matchAll(expression)) {
    const expressionStart = (match.index ?? 0) + match[1].length
    const expressionEnd = expressionStart + match[2].length
    if (pos < expressionStart || pos > expressionEnd) continue
    const segments = parseExpressionPath(match[2])
    if (segments === undefined) continue
    const doc = hoverForPath(segments, model)
    if (doc === undefined) return undefined
    return { ...doc, from: expressionStart, to: expressionEnd }
  }
  const nodeExpression = /(^|[^A-Za-z0-9_$])(node(?:\s*\.\s*[A-Za-z_$][\w$]*)+)/g
  for (const match of text.matchAll(nodeExpression)) {
    const expressionStart = (match.index ?? 0) + match[1].length
    const expressionEnd = expressionStart + match[2].length
    if (pos < expressionStart || pos > expressionEnd) continue
    const name = match[2].split('.').map(part => part.trim()).filter(Boolean)[1]
    const capability = (model?.scriptApi?.nodeCapabilities ?? []).find(entry => entry.name === name)
    if (capability === undefined) return undefined
    return {
      title: `node.${name}`,
      signature: capability.kind === 'function' ? capability.detail : '',
      docs: capability.detail,
      from: expressionStart,
      to: expressionEnd,
    }
  }
  return undefined
}

function callStackAt(text, pos) {
  const stack = []
  let quote
  let i = 0
  while (i < pos) {
    const ch = text[i]
    if (quote !== undefined) {
      if (ch === '\\') {
        i += 2
        continue
      }
      if (ch === quote) quote = undefined
      i += 1
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      i += 1
      continue
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < pos && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2
      while (i < pos && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (ch === '(' || ch === '{' || ch === '[') {
      let callee
      if (ch === '(') {
        const head = text.slice(0, i).trimEnd()
        const match = /ctx(?:\.[A-Za-z_$][\w$]*)+$/.exec(head)
        if (match !== null) callee = match[0]
      }
      stack.push({ kind: ch, callee, commas: 0 })
      i += 1
      continue
    }
    if (ch === ')' || ch === '}' || ch === ']') {
      stack.pop()
      i += 1
      continue
    }
    if (ch === ',') {
      const top = stack[stack.length - 1]
      if (top !== undefined) top.commas += 1
      i += 1
      continue
    }
    i += 1
  }
  if (quote !== undefined) return undefined
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const frame = stack[index]
    if (frame.kind === '(' && frame.callee !== undefined) return frame
  }
  return undefined
}

function parseHelperArgs(detail, name) {
  if (typeof detail !== 'string') return []
  const match = new RegExp(`^${name}\\(([^)]*)\\)`).exec(detail)
  if (match === null) return []
  return match[1].split(',').map(part => part.trim()).filter(Boolean).map(part => {
    const optional = part.endsWith('?')
    const clean = optional ? part.slice(0, -1) : part
    const [argName, argType] = clean.split(':').map(entry => entry.trim())
    return { name: argName || clean, label: argName || clean, type: argType || '', required: !optional }
  })
}

export function callContextAt(text, pos, model) {
  if (model === null || model === undefined) return undefined
  const frame = callStackAt(text, pos)
  if (frame === undefined) return undefined
  const segments = parseExpressionPath(frame.callee)
  if (segments === undefined) return undefined
  const fn = findFunction(model, segments)
  if (fn !== undefined) {
    return {
      kind: 'function',
      name: functionPath(fn),
      args: (fn.inputs ?? []).map(input => ({
        name: input.name,
        label: input.label ?? input.name,
        type: functionTypeText(input.type),
        required: input.required === true,
        rest: input.rest === true,
      })),
      activeIndex: frame.commas,
      output: functionTypeText(fn.output ?? { type: 'any' }),
    }
  }
  if (segments.length === 2 && segments[1] === 'request') {
    return { kind: 'request', name: 'ctx.request', args: [{ name: 'options', label: 'options', type: 'object', required: true }], activeIndex: 0 }
  }
  if (segments.length === 4 && segments[1] === 'util' && segments[2] === 'format') {
    const helper = (model.scriptApi.formatHelpers ?? []).find(entry => entry.name === segments[3])
    if (helper !== undefined) {
      return { kind: 'format', name: `ctx.util.format.${segments[3]}`, args: parseHelperArgs(helper.detail, segments[3]), activeIndex: frame.commas, description: helper.detail }
    }
  }
  const member = memberByName(model, segments.slice(1).join('.'))
  if (member !== undefined && member.kind === 'function') {
    return {
      kind: 'function',
      name: `ctx.${segments.slice(1).join('.')}`,
      args: parseHelperArgs(member.detail, segments[segments.length - 1]),
      activeIndex: frame.commas,
      description: member.detail,
    }
  }
  return undefined
}
