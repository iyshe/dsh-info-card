/**
 * Expression language: `$fn(args)`, `$platform.param`, `$env.NAME`, literals and
 * `record` field access. Pure parser, type checker and parameter type
 * inference. The parser and type inference are retained for v7 migration
 * codegen and host function argument validation; the runtime itself executes
 * user functions as JavaScript in the sandbox.
 *
 * This module imports nothing from Node, so the client editor can reuse it.
 */

export const MAX_EXPRESSION_LENGTH = 1024
export const MAX_EXPRESSION_DEPTH = 8
export const MAX_EXPRESSION_ARGS = 16

/**
 * @typedef {{ type: 'literal', value: string | number | boolean | null, pos: number }
 *   | { type: 'var', platform: string, key: string, pos: number }
 *   | { type: 'env', name: string, pos: number }
 *   | { type: 'call', fn: string, args: ExpressionArg[], pos: number }
 *   | { type: 'member', target: ExpressionNode, field: string, pos: number }} ExpressionNode
 * @typedef {{ name?: string, expr: ExpressionNode }} ExpressionArg
 */

function syntaxError(code, message, position = 0) {
  return { code, message, position }
}

class Parser {
  text: string
  index: number
  depth: number

  constructor(text: string) {
    this.text = text
    this.index = 0
    this.depth = 0
  }

  skipSpace() {
    while (this.index < this.text.length && /\s/.test(this.text[this.index])) this.index++
  }

  error(message: string, position = this.index): any {
    return { error: syntaxError('invalid-expression', message, position) }
  }

  peek() {
    this.skipSpace()
    return this.text[this.index]
  }

  identifier() {
    this.skipSpace()
    const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.text.slice(this.index))
    if (match === null) return undefined
    this.index += match[0].length
    return match[0]
  }

  string(quote) {
    const start = this.index
    this.index++
    let out = ''
    while (this.index < this.text.length) {
      const ch = this.text[this.index]
      if (ch === quote) {
        this.index++
        return out
      }
      if (ch === '\\') {
        this.index++
        const next = this.text[this.index]
        if (next === 'n') out += '\n'
        else if (next === 't') out += '\t'
        else if (next === 'r') out += '\r'
        else if (next === '\\' || next === '"' || next === "'") out += next
        else return this.error('unsupported escape sequence', this.index)
        this.index++
        continue
      }
      out += ch
      this.index++
    }
    return this.error('unterminated string', start)
  }

  number() {
    this.skipSpace()
    const match = /^-?\d+(?:\.\d+)?/.exec(this.text.slice(this.index))
    if (match === null) return undefined
    this.index += match[0].length
    return Number(match[0])
  }

  parse(): any {
    this.skipSpace()
    if (this.index >= this.text.length) return this.error('expression is empty')
    const node = this.expression()
    if (node === undefined || node.error !== undefined) return node
    this.skipSpace()
    if (this.index < this.text.length) return this.error('unexpected input')
    return node
  }

  expression(): any {
    let node = this.atom()
    if (node === undefined || node.error !== undefined) return node
    for (;;) {
      this.skipSpace()
      if (this.text[this.index] !== '.') return node
      this.index++
      const field = this.identifier()
      if (field === undefined) return this.error('expected a field name')
      node = { type: 'member', target: node, field, pos: this.index }
    }
  }

  atom(): any {
    this.skipSpace()
    const ch = this.text[this.index]
    const pos = this.index
    if (ch === undefined) return this.error('unexpected end of expression')
    if (ch === '(') {
      this.index++
      this.depth++
      if (this.depth > MAX_EXPRESSION_DEPTH) return this.error('expression is nested too deeply')
      const inner = this.expression()
      if (inner === undefined || inner.error !== undefined) return inner
      this.skipSpace()
      if (this.text[this.index] !== ')') return this.error('expected )')
      this.index++
      this.depth--
      return inner
    }
    if (ch === '"' || ch === "'") {
      const value = this.string(ch)
      if (value !== null && typeof value === 'object' && value.error !== undefined) return value
      return { type: 'literal', value, pos }
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const value = this.number()
      if (value === undefined) return this.error('invalid number')
      return { type: 'literal', value, pos }
    }
    if (ch === '$') {
      this.index++
      const name = this.identifier()
      if (name === undefined) return this.error('expected a function or variable name')
      this.skipSpace()
      if (this.text[this.index] === '(') {
        const args = this.arguments()
        if (args === undefined || args.error !== undefined) return args
        return { type: 'call', fn: name, args, pos }
      }
      if (this.text[this.index] === '.') {
        this.index++
        const key = this.identifier()
        if (key === undefined) return this.error('expected a parameter name')
        if (name === 'env') return { type: 'env', name: key, pos }
        return { type: 'var', platform: name, key, pos }
      }
      return this.error('variables must be written as $platform.parameter')
    }
    const word = this.identifier()
    if (word === 'true') return { type: 'literal', value: true, pos }
    if (word === 'false') return { type: 'literal', value: false, pos }
    if (word === 'null') return { type: 'literal', value: null, pos }
    if (word !== undefined) return this.error(`unexpected identifier: ${word}`)
    return this.error(`unexpected character: ${ch}`)
  }

  arguments(): any {
    this.index++
    this.depth++
    if (this.depth > MAX_EXPRESSION_DEPTH) return this.error('expression is nested too deeply')
    const args = []
    this.skipSpace()
    if (this.text[this.index] === ')') {
      this.index++
      this.depth--
      return args
    }
    for (;;) {
      this.skipSpace()
      if (args.length >= MAX_EXPRESSION_ARGS) return this.error('too many arguments')
      const mark = this.index
      const maybeName = this.identifier()
      this.skipSpace()
      let name
      if (maybeName !== undefined && this.text[this.index] === ':') {
        this.index++
        name = maybeName
      } else {
        this.index = mark
      }
      const expr = this.expression()
      if (expr === undefined || expr.error !== undefined) return expr
      args.push(name === undefined ? { expr } : { name, expr })
      this.skipSpace()
      const next = this.text[this.index]
      if (next === ',') {
        this.index++
        continue
      }
      if (next === ')') {
        this.index++
        this.depth--
        return args
      }
      return this.error('expected , or )')
    }
  }
}

/**
 * Parse one expression. Never throws.
 * @param {unknown} text
 * @returns {{ok: true, ast: ExpressionNode} | {ok: false, error: {code: string, message: string, position: number}}}
 */
export function parseExpression(text) {
  if (typeof text !== 'string') return { ok: false, error: syntaxError('invalid-expression', 'expression must be text') }
  if (text.length > MAX_EXPRESSION_LENGTH) {
    return { ok: false, error: syntaxError('expression-too-long', `expression exceeds ${MAX_EXPRESSION_LENGTH} characters`) }
  }
  const parser = new Parser(text)
  const result = parser.parse()
  if (result !== undefined && result.error !== undefined) return { ok: false, error: result.error }
  if (result === undefined || result === null || typeof result !== 'object') {
    return { ok: false, error: syntaxError('invalid-expression', 'expression is empty') }
  }
  return { ok: true, ast: result }
}

/** @param {unknown} type */
function typeOf(type: any): any {
  if (type === null || type === undefined) return 'any'
  return type
}

/** @param {unknown} type */
export function isRecordType(type) {
  return type !== null && typeof type === 'object' && type.type === 'record'
}

/**
 * @param {unknown} actual
 * @param {unknown} expected
 * @returns {boolean}
 */
export function isAssignable(actual, expected) {
  const a = typeOf(actual)
  const e = typeOf(expected)
  if (e === 'any' || a === 'any') return true
  if (typeof a === 'object' && typeof e === 'object') {
    if (a.type === 'record' && e.type === 'record') {
      const actualFields = new Map<string, any>((a.fields ?? []).map((field: any) => [field.name, field]))
      for (const field of e.fields ?? []) {
        const found = actualFields.get(field.name)
        if (found === undefined) {
          if (field.optional === true) continue
          return false
        }
        if (!isAssignable(found.type, field.type)) return false
      }
      return true
    }
    return false
  }
  if (typeof a === 'object' || typeof e === 'object') return false
  if (e === 'text') return a === 'text' || a === 'number' || a === 'boolean' || a === 'time'
  if (e === 'number') return a === 'number' || a === 'time'
  if (e === 'time') return a === 'time' || a === 'number'
  if (e === 'boolean') return a === 'boolean'
  return a === e
}

/** @param {unknown} type @returns {string} */
export function typeLabel(type) {
  if (typeof type === 'string') return type
  if (type !== null && typeof type === 'object') {
    if (type.type === 'record') {
      return `{ ${(type.fields ?? []).map(field => `${field.name}: ${typeLabel(field.type)}`).join(', ')} }`
    }
  }
  return 'any'
}

function paramKindType(param) {
  if (param === undefined || param === null) return 'any'
  if (param.type === 'text' || param.type === 'select' || param.type === 'secret' || param.type === 'env') return 'text'
  if (param.type === 'boolean') return 'boolean'
  if (param.type === 'expression') return 'any'
  return 'any'
}

/**
 * Function metadata needed for static checking and editor hints.
 * @typedef {{ name: string, type: string, required?: boolean, default?: any, rest?: boolean, optional?: boolean }} ExpressionInput
 * @typedef {{ id: string, inputs: ExpressionInput[], output: unknown }} ExpressionFunction
 */

/**
 * Bind an expression call's arguments against a function's inputs.
 * Returns either the resolved types per input (for checking) or an error.
 * @param {ExpressionFunction} spec
 * @param {ExpressionArg[]} args
 * @param {(node: ExpressionNode) => unknown} check
 */
function bindCall(spec, args, check) {
  const inputs = Array.isArray(spec.inputs) ? spec.inputs : []
  const bound = new Map()
  const rest = []
  let positional = 0
  let sawNamed = false
  for (const arg of args) {
    if (arg.name !== undefined) {
      sawNamed = true
      const input = inputs.find(entry => entry.name === arg.name)
      if (input === undefined) return { error: { code: 'unknown-arg', message: `unknown argument: ${arg.name}` } }
      if (input.rest === true) return { error: { code: 'invalid-args', message: `the rest argument ${input.name} cannot be named` } }
      if (bound.has(input.name)) return { error: { code: 'duplicate-arg', message: `duplicate argument: ${input.name}` } }
      const actual = check(arg.expr)
      if (actual.error !== undefined) return actual
      if (!isAssignable(actual.type, input.type)) {
        return { error: { code: 'invalid-arg-type', message: `${arg.name} expects ${typeLabel(input.type)}` } }
      }
      bound.set(input.name, actual.type)
      continue
    }
    if (sawNamed) return { error: { code: 'invalid-args', message: 'positional arguments must come before named ones' } }
    const input = inputs[positional]
    if (input === undefined) return { error: { code: 'too-many-args', message: 'too many arguments' } }
    const actual = check(arg.expr)
    if (actual.error !== undefined) return actual
    if (input.rest === true) {
      if (!isAssignable(actual.type, input.type)) return { error: { code: 'invalid-arg-type', message: `${input.name} expects ${typeLabel(input.type)}` } }
      rest.push(actual.type)
      continue
    }
    if (!isAssignable(actual.type, input.type)) return { error: { code: 'invalid-arg-type', message: `${input.name} expects ${typeLabel(input.type)}` } }
    bound.set(input.name, actual.type)
    positional++
  }
  for (const input of inputs) {
    if (input.rest === true) continue
    if (input.required === true && input.default === undefined && !bound.has(input.name)) {
      return { error: { code: 'missing-arg', message: `missing argument: ${input.name}` } }
    }
  }
  return { bound, rest }
}

/**
 * @typedef {{ functionOf: (id: string) => ExpressionFunction | undefined, platformExists: (id: string) => boolean, typeOfParam: (platform: string, key: string) => unknown }}
 */

/**
 * Infer and check one expression.
 * @param {ExpressionNode} node
 * @param {{functionOf: (id: string) => ExpressionFunction | undefined, platformExists: (id: string) => boolean, typeOfParam: (platform: string, key: string) => unknown}} env
 * @returns {{ok: true, type: unknown} | {ok: false, error: {code: string, message: string}}}
 */
export function checkExpression(node, env) {
  if (node === null || typeof node !== 'object') return { ok: false, error: { code: 'invalid-expression', message: 'invalid expression node' } }
  if (node.type === 'literal') {
    if (node.value === null) return { ok: true, type: 'any' }
    if (typeof node.value === 'number') return { ok: true, type: 'number' }
    if (typeof node.value === 'boolean') return { ok: true, type: 'boolean' }
    return { ok: true, type: 'text' }
  }
  if (node.type === 'env') return { ok: true, type: 'text' }
  if (node.type === 'var') {
    if (typeof env.platformExists !== 'function' || !env.platformExists(node.platform)) {
      return { ok: false, error: { code: 'unknown-platform', message: `unknown platform: ${node.platform}` } }
    }
    const type = env.typeOfParam ? env.typeOfParam(node.platform, node.key) : undefined
    if (type === undefined) return { ok: false, error: { code: 'unknown-param', message: `unknown parameter: $${node.platform}.${node.key}` } }
    return { ok: true, type }
  }
  if (node.type === 'call') {
    const spec = env.functionOf ? env.functionOf(node.fn) : undefined
    if (spec === undefined) return { ok: false, error: { code: 'unknown-function', message: `unknown function: $${node.fn}` } }
    const bound = bindCall(spec, node.args, child => {
      const checked = checkExpression(child, env)
      return checked.ok ? checked : { error: checked.error }
    })
    if (bound.error !== undefined) return { ok: false, error: bound.error }
    return { ok: true, type: spec.output ?? 'any' }
  }
  if (node.type === 'member') {
    const target = checkExpression(node.target, env)
    if (target.ok === false) return target
    if (!isRecordType(target.type)) {
      return { ok: false, error: { code: 'invalid-member', message: `cannot read .${node.field} from ${typeLabel(target.type)}` } }
    }
    const field = (target.type.fields ?? []).find(entry => entry.name === node.field)
    if (field === undefined) return { ok: false, error: { code: 'unknown-field', message: `unknown output field: ${node.field}` } }
    return { ok: true, type: field.type }
  }
  return { ok: false, error: { code: 'invalid-expression', message: 'unknown expression node' } }
}

/**
 * Infer the type of every platform parameter expression. Built-in kinds map to
 * their natural types (text/boolean); expression params are inferred from
 * their ASTs, including cross-platform references. Failures are recorded by
 * `platform:key` without throwing.
 * @param {Array<Record<string, any>>} platforms
 * @param {(id: string) => ExpressionFunction | undefined} functionOf
 * @returns {{ types: Map<string, unknown>, errors: Map<string, {code: string, message: string}> }}
 */
export function analyzeParamTypes(platforms, functionOf) {
  const byPlatform = new Map<string, any>((platforms ?? []).map(platform => [platform.id, platform]))
  const types = new Map()
  const errors = new Map()
  const stack = new Set()

  function typeOf(platformId, key) {
    const id = `${platformId}:${key}`
    if (types.has(id)) return types.get(id)
    if (errors.has(id)) return undefined
    if (stack.has(id)) {
      errors.set(id, { code: 'param-cycle', message: `parameter cycle includes $${platformId}.${key}` })
      return undefined
    }
    const platform = byPlatform.get(platformId)
    const param = (platform?.params ?? []).find(entry => entry.key === key)
    if (param === undefined) {
      errors.set(id, { code: 'unknown-param', message: `unknown parameter: $${platformId}.${key}` })
      return undefined
    }
    if (param.type !== 'expression') {
      const type = paramKindType(param)
      types.set(id, type)
      return type
    }
    stack.add(id)
    const parsed = parseExpression(param.expression)
    if (parsed.ok === false) {
      errors.set(id, parsed.error)
      stack.delete(id)
      return undefined
    }
    const checked = checkExpression(parsed.ast, {
      functionOf,
      platformExists: candidate => byPlatform.has(candidate),
      typeOfParam: (candidatePlatform, candidateKey) => typeOf(candidatePlatform, candidateKey),
    })
    stack.delete(id)
    if (checked.ok === false) {
      const existing = errors.get(id)
      if (!(existing?.code === 'param-cycle' && checked.error.code === 'unknown-param')) errors.set(id, checked.error)
      return undefined
    }
    types.set(id, checked.type)
    return checked.type
  }

  for (const platform of platforms ?? []) {
    for (const param of platform?.params ?? []) {
      const id = `${platform.id}:${param.key}`
      try {
        typeOf(platform.id, param.key)
      } catch (error) {
        errors.set(id, { code: 'invalid-expression', message: error?.message ?? 'parameter analysis failed' })
      }
    }
  }
  return { types, errors }
}
