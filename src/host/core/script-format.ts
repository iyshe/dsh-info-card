/** Pretty-print one user script function expression with Babel. */
import { parse } from '@babel/parser'
import { generate } from '@babel/generator'

function invalid(message) {
  const error: any = new Error(message)
  error.code = 'invalid-script'
  error.field = 'source'
  return error
}

/**
 * Parse and regenerate a function expression so one-line scripts become
 * indented, readable JavaScript. This only changes whitespace/punctuation
 * emitted by the generator; it never executes the script.
 * @param {unknown} source
 * @returns {string}
 */
export function formatScriptSource(source) {
  if (typeof source !== 'string' || source.trim() === '') throw invalid('a script is required')
  const text = source.trim().replace(/;+\s*$/, '')
  let ast
  try {
    ast = parse(`(${text})`, { sourceType: 'script' })
  } catch (error) {
    throw invalid(error?.message ?? 'the script is not valid JavaScript')
  }
  const statement: any = ast.program.body[0]
  if (statement?.type !== 'ExpressionStatement') throw invalid('the script must be a JavaScript function expression')
  const expression = statement.expression
  if (expression?.type !== 'FunctionExpression' && expression?.type !== 'ArrowFunctionExpression') {
    throw invalid('the script must be a JavaScript function expression')
  }
  return generate(expression, {
    comments: true,
    compact: false,
    retainLines: false,
    jsescOption: { minimal: true },
  }).code
}
