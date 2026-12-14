/** Runtime evaluator for expressions: calls whitelisted functions and resolves variables. */
import { parseExpression } from './expression.ts'
import { functionSpec, invokeFunction } from './functions.ts'
import { missingError } from './params.ts'

function fail(code, message, extra = {}) {
  const error: any = new Error(message)
  error.code = code
  Object.assign(error, extra)
  return error
}

function processEnvOf(env) {
  return env?.processEnv ?? process.env
}

/**
 * Bind a call's evaluated arguments to the declared input names.
 * @param {import('./types.ts').FunctionSpec} spec
 * @param {Array<{ name?: string, expr: any }>} argNodes
 * @param {Record<string, any>} ctx
 */
async function bindArguments(spec, argNodes, ctx) {
  const inputs = spec.inputs ?? []
  const args = {}
  const rest = []
  let positional = 0
  for (const arg of argNodes) {
    const value = await evaluateExpression(arg.expr, ctx)
    if (arg.name !== undefined) {
      args[arg.name] = value
      continue
    }
    const input = inputs[positional]
    if (input === undefined) continue
    if (input.rest === true) {
      rest.push(value)
      continue
    }
    args[input.name] = value
    positional++
  }
  const restInput = inputs.find(input => input.rest === true)
  if (restInput !== undefined) args[restInput.name] = rest
  return args
}

/**
 * Cache key for one function call. Volatile functions are never cached.
 * @param {import('./types.ts').FunctionSpec} spec
 * @param {Record<string, any>} args
 * @param {string} platformId
 */
function callCacheKey(spec, args, platformId) {
  const base = spec.cacheKey !== undefined ? spec.cacheKey(args) : JSON.stringify(args)
  return `fn:${spec.id}:${base}${spec.platformScoped === true ? `@${platformId}` : ''}`
}

/**
 * @param {any} node
 * @param {Record<string, any>} ctx
 */
export async function evaluateExpression(node, ctx) {
  if (node === null || typeof node !== 'object') throw fail('invalid-expression', 'invalid expression node')
  if (node.type === 'literal') return node.value
  if (node.type === 'env') {
    const value = processEnvOf(ctx.env)[node.name]
    if (value === undefined) throw missingError('env', node.name)
    return value
  }
  if (node.type === 'var') return ctx.resolver.resolve(node.platform, node.key)
  if (node.type === 'member') {
    const target = await evaluateExpression(node.target, ctx)
    if (target === null || typeof target !== 'object' || Array.isArray(target) || !Object.prototype.hasOwnProperty.call(target, node.field)) {
      throw fail('unknown-field', `the value has no field: ${node.field}`)
    }
    return target[node.field]
  }
  if (node.type === 'call') {
    const spec = functionSpec(node.fn)
    if (spec === undefined) throw fail('unknown-function', `unknown function: $${node.fn}`)
    const args = await bindArguments(spec, node.args, ctx)
    const env = ctx.env
    const cache = env === null || env === undefined ? undefined : (env.fnCache ?? (env.fnCache = new Map()))
    const key = callCacheKey(spec, args, ctx.platformId)
    const cacheable = spec.volatile !== true && cache !== undefined
    if (cacheable && cache.has(key)) return cache.get(key)

    let values
    if (Array.isArray(spec.needsParams) && spec.needsParams.length > 0) {
      values = {}
      for (const paramKey of spec.needsParams) {
        values[paramKey] = await ctx.resolver.resolve(ctx.platformId, paramKey)
      }
    }
    const result = await invokeFunction(node.fn, args, { ...ctx, values: values ?? ctx.values })
    if (cacheable) cache.set(key, result)
    return result
  }
  throw fail('invalid-expression', 'unknown expression node')
}

/**
 * Parse and evaluate one expression string. Parse errors are thrown with their
 * stable code; callers decide whether they mean "unconfigured" or "error".
 * @param {string} text
 * @param {Record<string, any>} ctx
 */
export async function evaluateExpressionText(text, ctx) {
  const cache = ctx.env?.exprAstCache
  let ast
  if (cache !== undefined && cache.has(text)) {
    ast = cache.get(text)
  } else {
    const parsed = parseExpression(text)
    if (parsed.ok === false) throw fail(parsed.error.code, parsed.error.message)
    ast = parsed.ast
    if (cache !== undefined) cache.set(text, ast)
  }
  return evaluateExpression(ast, ctx)
}
