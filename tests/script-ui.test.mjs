import test from 'node:test'
import assert from 'node:assert/strict'
import { buildScriptModel, callContextAt, completionAt, hoverAt, functionSignature } from '../src/client/app/script-ui.ts'

const functions = [
  {
    id: 'dshBalance',
    path: 'ctx.integration.dsh.balance',
    kind: 'host',
    label: 'Account balance',
    volatile: false,
    inputs: [{ name: 'includeBonus', label: 'Bonus', type: 'boolean', default: true }],
    output: { type: 'record', fields: [{ name: 'value', type: 'number' }] },
  },
  {
    id: 'sum',
    path: 'ctx.util.sum',
    kind: 'pure',
    label: 'Sum',
    volatile: false,
    inputs: [
      { name: 'a', label: 'A', type: 'number', required: true },
      { name: 'b', label: 'B', type: 'number', required: true },
      { name: 'rest', label: 'More', type: 'number', rest: true },
    ],
    output: 'number',
  },
]

const definitions = {
  functions,
  platforms: [
    {
      id: 'demo', label: 'Demo', params: [
        { key: 'region', label: 'Region', type: 'text' },
        { key: 'city', label: 'City', type: 'env', env: 'CITY' },
        { key: 'token', label: 'Token', type: 'secret' },
      ],
    },
    {
      id: 'other', label: 'Other', params: [
        { key: 'limit', label: 'Limit', type: 'text' },
      ],
    },
  ],
  scriptApi: {
    members: [
      { name: 'ctx.params', kind: 'property', detail: 'Current platform parameters' },
      { name: 'ctx.platforms', kind: 'property', detail: 'Other platform parameters' },
      { name: 'ctx.env', kind: 'property', detail: 'Environment variables' },
      { name: 'ctx.system', kind: 'property', detail: 'System information' },
      { name: 'ctx.request', kind: 'function', detail: 'request(options) → parsed JSON' },
      { name: 'ctx.util', kind: 'property', detail: 'Utility tools' },
      { name: 'ctx.integration', kind: 'property', detail: 'Third-party platform integrations' },
      { name: 'ctx.util.format', kind: 'property', detail: 'Formatting helpers' },
      { name: 'ctx.util.regex', kind: 'property', detail: 'Regular expression helpers' },
      { name: 'ctx.util.regex.test', kind: 'function', detail: 'test(text: text, pattern: text, flags: text?) → boolean' },
      { name: 'ctx.util.regex.numbers', kind: 'function', detail: 'numbers(text: text) → number[] from text (signs, decimals, thousands, exponents)' },
      { name: 'ctx.util.error', kind: 'function', detail: 'error(name, message) → Error with name/code' },
      { name: 'ctx.util.requireParam', kind: 'function', detail: 'requireParam(name) → required parameter value' },
      { name: 'ctx.integration.dsh', kind: 'property', detail: 'DSH account integration helpers' },
    ],
    systemFields: [
      { name: 'hostname', detail: 'Host name' },
      { name: 'cpuUsage', detail: 'Whole-machine CPU usage ratio (0..1)' },
      { name: 'memoryUsage', detail: 'Whole-machine memory usage ratio (0..1)' },
    ],
    requestOptions: [
      { name: 'method', detail: 'HTTP method' },
      { name: 'url', detail: 'Request URL' },
    ],
    formatHelpers: [
      { name: 'currency', detail: 'currency(value, symbol?) → currency text' },
      { name: 'percent', detail: 'percent(value, decimals?) → percentage text' },
    ],
  },
}

const model = buildScriptModel({ definitions, platformId: 'demo' })

function completion(text) {
  return completionAt(text, text.length, model)
}

test('script model exposes draft platform parameters and build-time functions', () => {
  const draft = buildScriptModel({
    definitions,
    platformId: 'draft',
    draftPlatform: { id: 'draft', label: 'Draft', params: [{ key: 'fresh', label: 'Fresh', type: 'text' }] },
  })
  assert.deepEqual(draft.currentPlatform.params.map(param => param.key), ['fresh'])
  assert.equal(draft.functions.length, 2)
})

test('ctx completions cover members, functions and nested context paths', () => {
  const root = completion('async function (ctx) { ctx.')
  assert.ok(root.items.some(item => item.label === 'params'))
  assert.ok(root.items.some(item => item.label === 'util'))
  assert.ok(root.items.some(item => item.label === 'integration'))
  assert.equal(root.items.some(item => item.label === 'dshBalance'), false)
  assert.deepEqual(completion('async function (ctx) { ctx.params.').items.map(item => item.label), ['region', 'city', 'token'])
  assert.deepEqual(completion('async function (ctx) { ctx.platforms.').items.map(item => item.label), ['demo', 'other'])
  assert.deepEqual(completion('async function (ctx) { ctx.platforms["other"].params.').items.map(item => item.label), ['limit'])
  assert.deepEqual(completion('async function (ctx) { ctx.env.').items.map(item => item.label), ['CITY'])
  assert.deepEqual(completion('async function (ctx) { ctx.system.').items.map(item => item.label), ['hostname', 'cpuUsage', 'memoryUsage'])
  assert.deepEqual(completion('async function (ctx) { ctx.util.format.').items.map(item => item.label), ['currency', 'percent'])
  assert.ok(completion('async function (ctx) { ctx.util.').items.some(item => item.label === 'sum' && item.kind === 'function'))
  assert.ok(completion('async function (ctx) { ctx.util.').items.some(item => item.label === 'error' && item.kind === 'function'))
  assert.ok(completion('async function (ctx) { ctx.util.').items.some(item => item.label === 'format'))
  assert.ok(completion('async function (ctx) { ctx.util.').items.some(item => item.label === 'regex'))
  assert.deepEqual(completion('async function (ctx) { ctx.util.regex.').items.map(item => item.label), ['test', 'numbers'])
  assert.deepEqual(completion('async function (ctx) { ctx.integration.').items.map(item => item.label), ['dsh'])
  assert.deepEqual(completion('async function (ctx) { ctx.integration.dsh.').items.map(item => item.label), ['balance'])
  const request = completion('async function (ctx) { ctx.request({ ')
  assert.deepEqual(request.items.map(item => item.label), ['method', 'url'])
  assert.equal(request.items[0].apply, 'method: ')
})

test('member completions infer common literal local variable types', () => {
  const text = 'async function (ctx) { let str = "abc"; str.'
  const result = completionAt(text, text.length, model)
  assert.ok(result.items.some(item => item.label === 'length' && item.kind === 'property'))
  assert.ok(result.items.some(item => item.label === 'toUpperCase' && item.kind === 'function'))
  const typed = 'async function (ctx) { let str = "abc"; str.toU'
  assert.deepEqual(completionAt(typed, typed.length, model).items.map(item => item.label), ['toUpperCase'])

  const number = 'async function (ctx) { const count = 42; count.'
  assert.ok(completionAt(number, number.length, model).items.some(item => item.label === 'toFixed'))
  const array = 'async function (ctx) { const rows = [1, 2]; rows.'
  assert.ok(completionAt(array, array.length, model).items.some(item => item.label === 'map'))
  const unknown = 'async function (ctx) { const value = await ctx.request({ url: "https://x.test" }); value.'
  assert.equal(completionAt(unknown, unknown.length, model), null)
})

test('function signature strings show typed inputs and output', () => {
  assert.equal(functionSignature(functions[0]), 'ctx.integration.dsh.balance(includeBonus?: boolean) → { value: number }')
  assert.equal(functionSignature(functions[1]), 'ctx.util.sum(a: number, b: number, ...rest?: number) → number')
})

test('hover documentation resolves functions, parameters and system members', () => {
  const functionText = 'async function (ctx) { return await ctx.integration.dsh.balance(true) }'
  const functionPos = functionText.indexOf('balance')
  const functionDoc = hoverAt(functionText, functionPos, model)
  assert.equal(functionDoc.title, 'ctx.integration.dsh.balance')
  assert.match(functionDoc.signature, /includeBonus/)
  assert.match(functionDoc.docs, /Account balance/)

  const paramText = 'async function (ctx) { return await ctx.params.region }'
  const paramDoc = hoverAt(paramText, paramText.indexOf('region'), model)
  assert.match(paramDoc.title, /params\.region/)
  assert.match(paramDoc.signature, /Region/)

  const systemText = 'async function (ctx) { return await ctx.system.hostname }'
  assert.equal(hoverAt(systemText, systemText.indexOf('hostname'), model).docs, 'Host name')
  const cpuText = 'async function (ctx) { return await ctx.system.cpuUsage }'
  assert.match(hoverAt(cpuText, cpuText.indexOf('cpuUsage'), model).docs, /0\.\.1/)
  const memoryText = 'async function (ctx) { return await ctx.system.memoryUsage }'
  assert.match(hoverAt(memoryText, memoryText.indexOf('memoryUsage'), model).docs, /0\.\.1/)
  const legacyText = 'async function (ctx) { return ctx.util.error("x", "y") }'
  const legacyDoc = hoverAt(legacyText, legacyText.indexOf('error'), model)
  assert.match(legacyDoc.title, /ctx\.util\.error/)
  assert.match(legacyDoc.docs, /Error with name/)
  const regexText = 'async function (ctx) { return ctx.util.regex.numbers("a1") }'
  const regexDoc = hoverAt(regexText, regexText.indexOf('numbers'), model)
  assert.equal(regexDoc.title, 'ctx.util.regex.numbers')
  assert.match(regexDoc.docs, /number\[\]/)
  assert.equal(hoverAt('async function (ctx) { return ctx.nope }', 30, model), undefined)
})

test('call signatures track the active positional argument', () => {
  const firstText = 'async function (ctx) { ctx.integration.dsh.balance('
  const first = callContextAt(firstText, firstText.length, model)
  assert.equal(first.name, 'ctx.integration.dsh.balance')
  assert.equal(first.activeIndex, 0)
  assert.equal(first.args[0].name, 'includeBonus')

  const secondText = 'async function (ctx) { ctx.util.sum(1, '
  const second = callContextAt(secondText, secondText.length, model)
  assert.equal(second.activeIndex, 1)
  assert.equal(second.args[1].name, 'b')

  const restText = 'async function (ctx) { ctx.util.sum(1, 2, 3, '
  const rest = callContextAt(restText, restText.length, model)
  assert.equal(rest.activeIndex, 3)

  assert.equal(callContextAt('async function (ctx) { return 1 }', 24, model), undefined)
  const requestText = 'async function (ctx) { ctx.request({ '
  const request = callContextAt(requestText, requestText.length, model)
  assert.equal(request.kind, 'request')
  assert.equal(request.args[0].name, 'options')
  const helperText = 'async function (ctx) { ctx.util.format.percent(0.5, '
  const helper = callContextAt(helperText, helperText.length, model)
  assert.equal(helper.name, 'ctx.util.format.percent')
  assert.equal(helper.args[1].name, 'decimals')
  const legacyText = 'async function (ctx) { ctx.util.requireParam('
  const legacy = callContextAt(legacyText, legacyText.length, model)
  assert.equal(legacy.name, 'ctx.util.requireParam')
  assert.equal(legacy.args[0].name, 'name')
  const regexText = 'async function (ctx) { ctx.util.regex.numbers('
  const regex = callContextAt(regexText, regexText.length, model)
  assert.equal(regex.name, 'ctx.util.regex.numbers')
  assert.equal(regex.args[0].name, 'text')
  assert.match(regex.description, /number\[\]/)
})

test('node completions cover the capability view and built-in module names', () => {
  const nodeModel = buildScriptModel({
    definitions: {
      ...definitions,
      scriptApi: {
        ...definitions.scriptApi,
        nodeCapabilities: [
          { name: 'require', kind: 'function', detail: 'require(id) → module' },
          { name: 'import', kind: 'function', detail: 'import(id) → Promise' },
          { name: 'process', kind: 'property', detail: 'The live Node process object' },
        ],
        nodeModules: [
          { name: 'node:fs/promises', detail: 'File system promises' },
          { name: 'node:os', detail: 'Operating system facts' },
        ],
      },
    },
    platformId: 'demo',
  })
  const text = 'async function (ctx, node) { node.'
  const members = completionAt(text, text.length, nodeModel)
  assert.ok(members.items.some(entry => entry.label === 'require' && entry.kind === 'function'))
  assert.ok(members.items.some(entry => entry.label === 'process'))
  const moduleText = "async function (ctx, node) { node.require('node:o"
  const modules = completionAt(moduleText, moduleText.length, nodeModel)
  assert.deepEqual(modules.items.map(entry => entry.label), ['node:os'])
  const hover = hoverAt('async function (ctx, node) { node.require("node:fs") }', 30, nodeModel)
  assert.equal(hover.title, 'node.require')
  assert.match(hover.docs, /require\(id\)/)
  const processHover = hoverAt('async function (ctx, node) { node.process }', 30, nodeModel)
  assert.equal(processHover.title, 'node.process')
})
