/** One-time conversion of legacy expressions and requests to JS scripts. */
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonFile, writeJsonFile } from './atomic.ts'
import { parseExpression } from './expression.ts'
import { functionSpec } from './functions.ts'
import { functionApiPath } from './function-api.ts'
import { weatherPromiseExpression } from './weather-migration.ts'
import { parsePath } from './path.ts'

const TOKEN = /\{(param|env):([A-Za-z_][A-Za-z0-9_]*)\}/g
const LEGACY_FIELDS = ['value', 'limit', 'currency', 'resetsAt', 'direction']

function failingScript(reason) {
  const message = JSON.stringify(`legacy definition could not be migrated: ${reason}`)
  return `async function (ctx) { const error = new Error(${message}); error.name = "migration-failed"; error.code = "migration-failed"; throw error; }`
}

function literal(value) {
  if (value === undefined) return 'undefined'
  return JSON.stringify(value)
}

function envAccess(name) {
  return `(() => { const value = ctx["env"][${literal(name)}]; if (value === undefined) { const error = new Error(${literal(`environment variable is not set: ${name}`)}); error.name = "missing-env"; error.code = "missing-env"; throw error; } return value; })()`
}

function translateExpression(node) {
  if (node === null || typeof node !== 'object') throw new Error('invalid expression')
  if (node.type === 'literal') return literal(node.value)
  if (node.type === 'var') {
    return `(await ctx["platforms"][${literal(node.platform)}]["params"][${literal(node.key)}])`
  }
  if (node.type === 'env') return envAccess(node.name)
  if (node.type === 'member') {
    return `(${translateExpression(node.target)})[${literal(node.field)}]`
  }
  if (node.type === 'call') {
    const spec = functionSpec(node.fn)
    if (spec === undefined) throw new Error(`unknown function: ${node.fn}`)
    const inputs = spec.inputs ?? []
    const named = new Map()
    const positional = []
    for (const arg of node.args ?? []) {
      if (arg.name !== undefined) named.set(arg.name, arg.expr)
      else positional.push(arg.expr)
    }
    const args = []
    let position = 0
    for (const input of inputs) {
      if (input.rest === true) {
        while (position < positional.length) args.push(translateExpression(positional[position++]))
        if (named.has(input.name)) args.push(translateExpression(named.get(input.name)))
        break
      }
      const expr = named.has(input.name) ? named.get(input.name) : positional[position++]
      args.push(expr === undefined ? 'undefined' : translateExpression(expr))
    }
    if (node.fn === 'weather') return `(await ${weatherPromiseExpression(args[0], args[1])})`
    const apiPath = functionApiPath(node.fn)
    if (apiPath === undefined) throw new Error(`function is no longer available: ${node.fn}`)
    return `(await ctx.${apiPath}(${args.join(', ')}))`
  }
  throw new Error(`unsupported expression node: ${String(node.type)}`)
}

function oldExpressionCode(expression) {
  const parsed = parseExpression(expression)
  if (parsed.ok === false) throw new Error(parsed.error.message ?? 'invalid expression')
  return translateExpression(parsed.ast)
}

function expressionScript(expression) {
  return `async function (ctx) {\n  return ${oldExpressionCode(expression)};\n}`
}

function emitTemplateString(value) {
  const text = String(value)
  const parts = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0
    if (index > last) parts.push(JSON.stringify(text.slice(last, index)))
    const name = match[2]
    parts.push(match[1] === 'param'
      ? `String(await ctx.util.requireParam(${literal(name)}))`
      : `String(ctx.util.requireEnv(${literal(name)}))`)
    last = index + match[0].length
  }
  if (last < text.length) parts.push(JSON.stringify(text.slice(last)))
  if (parts.length === 0) return '""'
  return `(${parts.join(' + ')})`
}

function emitTemplateValue(value) {
  if (typeof value === 'string') return emitTemplateString(value)
  if (Array.isArray(value)) return `[${value.map(emitTemplateValue).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, entry]) => `[${literal(key)}]: ${emitTemplateValue(entry)}`)
    return `{ ${entries.join(', ')} }`
  }
  return literal(value)
}

function requestOptionsCode(def) {
  const value = def.value
  if (value === null || typeof value !== 'object' || value.kind !== 'request') throw new Error('legacy request is missing')
  if (typeof value.url !== 'string' || value.url.trim() === '') throw new Error('legacy request has no URL')
  const parts = [
    `method: ${literal(String(value.method ?? 'GET').toUpperCase())}`,
    `url: ${emitTemplateValue(value.url)}`,
  ]
  if (value.headers !== undefined) parts.push(`headers: ${emitTemplateValue(value.headers)}`)
  if (value.query !== undefined) parts.push(`query: ${emitTemplateValue(value.query)}`)
  if (value.body !== undefined) parts.push(`body: ${emitTemplateValue(value.body)}`)
  if (value.acceptTextJson === true) parts.push('acceptTextJson: true')
  if (def.sign !== undefined && def.sign !== null) {
    const sign = def.sign
    if (typeof sign.scheme !== 'string' || sign.scheme === '') throw new Error('legacy signer has no scheme')
    const credentials = []
    for (const [role, paramKey] of Object.entries(sign.credentials ?? {})) {
      if (typeof paramKey !== 'string') throw new Error('legacy signer has an invalid credential')
      credentials.push(`[${literal(role)}]: await ctx.util.requireParam(${literal(paramKey)})`)
    }
    const signParts = [`scheme: ${literal(sign.scheme)}`, `credentials: { ${credentials.join(', ')} }`]
    if (sign.options !== undefined) signParts.push(`options: ${emitTemplateValue(sign.options)}`)
    parts.push(`sign: { ${signParts.join(', ')} }`)
  }
  return `{ ${parts.join(', ')} }`
}

function extractExpression(dataVar, path, field) {
  if (typeof path !== 'string') throw new Error(`legacy extract.${field} is not a path`)
  const segments = parsePath(path)
  if (segments === null) throw new Error(`legacy extract.${field} is malformed`)
  return `ctx.util.extract(${dataVar}, ${JSON.stringify(segments)}, ${literal(path)})`
}

function legacyFieldsCode(def) {
  const value = def.value
  if (value?.kind === 'expression') {
    const code = oldExpressionCode(value.expression)
    return [
      `  const __raw = ${code};`,
      '  const __fields = __raw !== null && typeof __raw === "object" && !Array.isArray(__raw) ? __raw : { value: __raw };',
    ].join('\n')
  }
  if (value?.kind === 'request') {
    const extract = def.extract
    if (extract === null || typeof extract !== 'object') throw new Error('legacy request has no extract')
    const lines = [`  const __data = await ctx.request(${requestOptionsCode(def)});`]
    const fields = []
    for (const field of LEGACY_FIELDS) {
      if (extract[field] === undefined) continue
      let code = extractExpression('__data', extract[field], field)
      if (field === 'value' && extract.derive === 'sum') {
        code = `(() => { const __array = ${code}; if (!Array.isArray(__array)) throw ctx.util.error("invalid-value", "sum requires an array at the value path"); const __numbers = __array.map((entry) => ctx.util.number(entry)); return __numbers.reduce((total, number) => total + number, 0); })()`
      }
      fields.push(`[${literal(field)}]: ${code}`)
    }
    if (extract.value === undefined) throw new Error('legacy request has no value path')
    lines.push(`  const __fields = { ${fields.join(', ')} };`)
    return lines.join('\n')
  }
  throw new Error('legacy definition has no supported value source')
}

function readoutCode(def, displayType) {
  const format = def.format !== null && typeof def.format === 'object' ? def.format : { kind: 'text' }
  const kind = format.kind
  const lines = []
  if (kidUnsupported(kind, displayType)) throw new Error(`unsupported legacy display ${displayType} for ${kind}`)
  if (kind === 'text') {
    lines.push('  if (__fields.value === undefined || __fields.value === null) throw ctx.util.error("invalid-value", "value is missing");')
    if (typeof format.template === 'string' && format.template !== '') {
      lines.push(`  return ctx.util.format.template(${literal(format.template)}, __fields).trim();`)
    } else {
      lines.push('  return String(__fields.value).trim();')
    }
    return lines.join('\n')
  }
  if (kind === 'boolean') {
    lines.push('  const __value = ctx.util.boolean(__fields.value);')
    if (displayType === 'switch') lines.push('  return __value;')
    else {
      const onLabel = typeof def.display?.options?.onLabel === 'string' ? def.display.options.onLabel : 'on'
      const offLabel = typeof def.display?.options?.offLabel === 'string' ? def.display.options.offLabel : 'off'
      lines.push(`  return __value ? ${literal(onLabel)} : ${literal(offLabel)};`)
    }
    return lines.join('\n')
  }
  if (kind === 'percent') {
    lines.push('  const __used = ctx.util.number(__fields.value);')
    lines.push('  const __limit = ctx.util.number(__fields.limit);')
    lines.push('  if (__limit === 0) throw ctx.util.error("invalid-value", "limit is missing or zero");')
    if (def.extract?.derive === 'remainingPercent') lines.push('  const __percent = ((__limit - __used) / __limit) * 100;')
    else lines.push('  const __percent = (__used / __limit) * 100;')
    if (displayType === 'bar') lines.push('  return Math.max(0, Math.min(100, __percent)) / 100;')
    else {
      const decimals = Number.isInteger(def.display?.options?.decimals) ? def.display.options.decimals : 0
      lines.push(`  return ctx.util.format.percent(Math.max(0, __percent), ${decimals});`)
    }
    return lines.join('\n')
  }
  if (kind === 'currency' || kind === 'tokens' || kind === 'credits' || kind === 'count') {
    lines.push('  const __numeric = ctx.util.number(__fields.value);')
    if (kind === 'currency') {
      lines.push(`  const __code = String(__fields.currency ?? ${literal(format.currency ?? 'CNY')} ?? "CNY").toUpperCase();`)
      if (format.symbol === '¥' || format.symbol === '$') {
        lines.push(`  const __symbol = ${literal(format.symbol)};`)
      } else {
        lines.push('  const __symbol = __code === "USD" ? "$" : "¥";')
      }
      lines.push('  return ctx.util.format.currency(__numeric, __symbol);')
    } else {
      lines.push('  const __limitNumber = ctx.util.maybeNumber(__fields.limit);')
      if (def.extract?.derive === 'remaining') {
        lines.push('  const __displayNumber = __limitNumber === undefined ? __numeric : __limitNumber - __numeric;')
      } else {
        lines.push('  const __displayNumber = __numeric;')
      }
      const unit = typeof format.unit === 'string' && format.unit !== '' ? ` ${format.unit}` : ''
      lines.push(`  return ctx.util.format.compact(__displayNumber) + ${literal(unit)};`)
    }
    return lines.join('\n')
  }
  throw new Error(`unsupported legacy format: ${String(kind)}`)
}

function kidUnsupported(kind, displayType) {
  if (kind === 'link') return false
  if (!['text', 'badge', 'bar', 'switch'].includes(displayType)) return true
  if (displayType === 'switch') return kind !== 'boolean'
  if (displayType === 'bar') return kind !== 'percent'
  return false
}

function buildMetadataScript(def) {
  const legacyFormat = def.format !== null && typeof def.format === 'object' ? def.format : {}
  if (legacyFormat.kind === 'link') {
    const url = def.link?.url
    if (typeof url !== 'string') throw new Error('legacy link has no URL')
    return {
      display: { type: 'text' },
      script: `async function (ctx) {\n  return ${literal(url)};\n}`,
    }
  }
  const displayType = ['text', 'badge', 'bar', 'switch'].includes(def.display?.type) ? def.display.type : 'text'
  const body = `${legacyFieldsCode(def)}\n${readoutCode(def, displayType)}`
  return {
    display: { type: displayType },
    script: `async function (ctx) {\n${body}\n}`,
  }
}

/**
 * Convert one legacy metadata definition. Unsupported shapes keep their id and
 * produce a script that reports a stable migration error.
 * @param {any} def
 */
export function migrateDefV7(def) {
  const base = {
    id: def?.id,
    label: def?.label,
    platform: def?.platform,
    ...(def?.refresh === undefined ? {} : { refresh: def.refresh }),
  }
  try {
    const converted = buildMetadataScript(def)
    return {
      def: { ...base, display: converted.display, script: converted.script },
      failed: false,
    }
  } catch (error) {
    return {
      def: {
        ...base,
        display: { type: 'text' },
        script: failingScript(error?.message ?? 'conversion failed'),
      },
      failed: true,
    }
  }
}

/**
 * Convert one platform's legacy expression parameters.
 * @param {any} platform
 */
export function migratePlatformV7(platform) {
  let failed = 0
  const params = (Array.isArray(platform?.params) ? platform.params : []).map(param => {
    if (param?.type !== 'expression') return param
    const next = { ...param, type: 'script' }
    delete next.expression
    try {
      if (typeof param.expression !== 'string') throw new Error('legacy expression is missing')
      next.script = expressionScript(param.expression)
    } catch (error) {
      failed += 1
      next.script = failingScript(error?.message ?? 'conversion failed')
    }
    return next
  })
  return { platform: { ...platform, params }, failed }
}

/**
 * Migrate metrics.json to version 7. All conversions happen before any file is
 * written; backups are made immediately before the write. Safe to re-run.
 * @param {string} dir - data directory.
 */
export function migrateDataV7(dir) {
  const metricsFile = join(dir, 'metrics.json')
  const layoutFile = join(dir, 'layout.json')
  const read = readJsonFile(metricsFile)
  if (read.missing === true || read.value === null || typeof read.value !== 'object' || Array.isArray(read.value)) {
    return { migrated: false, failed: 0 }
  }
  const raw = read.value
  if (Number(raw.version) >= 7) return { migrated: false, failed: 0 }
  const platforms = Array.isArray(raw.platforms)
    ? raw.platforms.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
    : []
  const defs = Array.isArray(raw.defs)
    ? raw.defs.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
    : []
  let failed = 0
  const nextPlatforms = platforms.map(platform => {
    const result = migratePlatformV7(platform)
    failed += result.failed
    return result.platform
  })
  const nextDefs = defs.map(def => {
    const result = migrateDefV7(def)
    if (result.failed) failed += 1
    return result.def
  })
  try {
    copyFileSync(metricsFile, join(dir, 'metrics.pre-v7.json'))
    if (existsSync(layoutFile)) copyFileSync(layoutFile, join(dir, 'layout.pre-v7.json'))
  } catch {
    // Match existing migration behavior: a missing backup directory must not
    // prevent the conversion from completing.
  }
  writeJsonFile(metricsFile, { ...raw, version: 7, platforms: nextPlatforms, defs: nextDefs })
  return { migrated: true, failed }
}
