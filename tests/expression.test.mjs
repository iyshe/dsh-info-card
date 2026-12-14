import test from 'node:test'
import assert from 'node:assert/strict'
import { parseExpression, checkExpression, analyzeParamTypes, typeLabel } from '../src/host/core/expression.ts'
import { functionSpec } from '../src/host/core/functions.ts'

const platforms = [
  { id: 'demo', params: [{ key: 'region', type: 'text' }, { key: 'calc', type: 'expression', expression: '$md5($demo.region)' }] },
  { id: 'other', params: [{ key: 'n', type: 'text', value: '3' }] },
]

function check(text) {
  const parsed = parseExpression(text)
  if (parsed.ok === false) return parsed
  const analysis = analyzeParamTypes(platforms, functionSpec)
  return checkExpression(parsed.ast, {
    functionOf: functionSpec,
    platformExists: id => platforms.some(platform => platform.id === id),
    typeOfParam: (platform, key) => analysis.types.get(`${platform}:${key}`),
  })
}

test('parses nested calls, named arguments, variables and member access', () => {
  const cases = [
    '$sum($randomInt(1,10), $randomInt(1,10))',
    '$weather(city: "上海", metric: "humidity")',
    '$demo.region',
    '$env.API_HOST',
    '$arkUsage(window: "session").value',
    '$formatTime($now(), "YYYY-MM-DD HH:mm")',
    '$sum(1, 2, 3)',
  ]
  for (const text of cases) assert.equal(parseExpression(text).ok, true, text)
})

test('rejects malformed expressions with a position', () => {
  for (const text of ['', '$region', '1 + 2', '"unterminated', '$md5(', '$md5(1', '$md5(1,,2)', 'text']) {
    const parsed = parseExpression(text)
    assert.equal(parsed.ok, false, text)
    assert.equal(parsed.error.code, 'invalid-expression')
    assert.equal(typeof parsed.error.position, 'number')
  }
})

test('expression limits are enforced', () => {
  assert.equal(parseExpression('$md5("' + 'x'.repeat(1100) + '")').error.code, 'expression-too-long')
  const deep = '$md5('.repeat(10) + '"x"' + ')'.repeat(10)
  assert.equal(parseExpression(deep).ok, false)
})

test('calls and member access yield typed results', () => {
  assert.deepEqual(check('$sum($randomInt(1,10), $randomInt(1,10))'), { ok: true, type: 'number' })
  assert.deepEqual(check('$weather(city: "上海", metric: "humidity")'), { ok: true, type: 'text' })
  assert.deepEqual(check('$formatTime($now(), "HH:mm")'), { ok: true, type: 'text' })
  assert.equal(check('$arkUsage(window: "session").value').type, 'number')
  assert.equal(check('$demo.region').type, 'text')
  assert.equal(check('$env.HOME').type, 'text')
})

test('record outputs expose their fields', () => {
  const type = check('$arkUsage(window: "session")')
  assert.equal(type.ok, true)
  assert.equal(typeLabel(type.type), '{ value: number, limit: number, resetsAt: time }')
})

test('unknown functions, variables and fields are refused', () => {
  assert.equal(check('$nope()').error.code, 'unknown-function')
  assert.equal(check('$demo.missing').error.code, 'unknown-param')
  assert.equal(check('$gone.value').error.code, 'unknown-platform')
  assert.equal(check('$arkUsage(window: "session").missing').error.code, 'unknown-field')
})

test('argument arity and types are checked', () => {
  assert.equal(check('$formatTime()').error.code, 'missing-arg')
  assert.equal(check('$formatTime(1, 2, 3)').error.code, 'too-many-args')
  assert.equal(check('$sum("x", 1)').error.code, 'invalid-arg-type')
  assert.equal(check('$formatTime(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17)').error.code, 'invalid-expression')
  assert.equal(check('$weather(city: "上海", metric: "humidity", extra: 1)').error.code, 'unknown-arg')
})

test('parameter type analysis follows cross-platform references', () => {
  const analysis = analyzeParamTypes([
    { id: 'a', params: [{ key: 'text', type: 'expression', expression: '$b.n' }] },
    { id: 'b', params: [{ key: 'n', type: 'expression', expression: '1' }] },
  ], functionSpec)
  assert.equal(analysis.types.get('a:text'), 'number')
  assert.equal(analysis.errors.size, 0)
})

test('parameter type analysis reports cycles and syntax errors', () => {
  const cycle = analyzeParamTypes([
    { id: 'a', params: [{ key: 'p', type: 'expression', expression: '$b.q' }] },
    { id: 'b', params: [{ key: 'q', type: 'expression', expression: '$a.p' }] },
  ], functionSpec)
  assert.ok([...cycle.errors.values()].some(error => error.code === 'param-cycle'))
  const syntax = analyzeParamTypes([{ id: 'a', params: [{ key: 'p', type: 'expression', expression: '$md5(' }] }], functionSpec)
  assert.equal(syntax.errors.get('a:p').code, 'invalid-expression')
})
