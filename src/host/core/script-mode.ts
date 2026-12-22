/** Detect whether a value/color function explicitly opts into the Node runtime. */
import { parseExpression } from '@babel/parser'

export type ScriptRuntime = 'quickjs' | 'node'

/** Remove outer whitespace and trailing semicolons; scripts are function expressions. */
export function normalizeScriptSource(source: unknown) {
  return typeof source === 'string' ? source.trim().replace(/;+\s*$/, '') : ''
}

/**
 * The extra positional parameter named `node` is the only Node opt-in.
 * Parse the function expression instead of using Function.length or source text.
 */
export function scriptRuntimeOf(source: unknown, kind: 'value' | 'color' | 'param' | string): ScriptRuntime {
  if (kind !== 'value' && kind !== 'color') return 'quickjs'
  const text = normalizeScriptSource(source)
  if (text === '') return 'quickjs'
  let expression: any
  try {
    expression = parseExpression(text, { sourceType: 'script', plugins: [] })
  } catch {
    return 'quickjs'
  }
  if (expression?.type !== 'FunctionExpression' && expression?.type !== 'ArrowFunctionExpression') {
    return 'quickjs'
  }
  const index = kind === 'value' ? 1 : 2
  const parameter = expression.params?.[index]
  const identifier = parameter?.type === 'AssignmentPattern' && parameter.left?.type === 'Identifier'
    ? parameter.left
    : parameter
  return identifier?.type === 'Identifier' && identifier.name === 'node' ? 'node' : 'quickjs'
}
