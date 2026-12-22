import test from 'node:test'
import assert from 'node:assert/strict'
import { scriptApiCatalog } from '../src/host/core/script-api.ts'
import { SYSTEM_FIELD_KEYS } from '../src/host/core/script-context.ts'

test('the script API catalog documents ctx members, system fields, request options and formats', () => {
  const en = scriptApiCatalog('en')
  assert.deepEqual(en.members.map(member => member.name), [
    'ctx.params', 'ctx.platforms', 'ctx.env', 'ctx.system', 'ctx.request', 'ctx.util', 'ctx.integration',
    'ctx.util.format', 'ctx.util.regex', 'ctx.util.regex.test', 'ctx.util.regex.match', 'ctx.util.regex.matchAll',
    'ctx.util.regex.groups', 'ctx.util.regex.replace', 'ctx.util.regex.split', 'ctx.util.regex.numbers',
    'ctx.util.regex.escape', 'ctx.util.error', 'ctx.util.maybeNumber', 'ctx.util.extract', 'ctx.util.requireParam',
    'ctx.util.requireEnv', 'ctx.integration.ark', 'ctx.integration.dsh', 'ctx.integration.github',
  ])
  assert.deepEqual(en.systemFields.map(field => field.name), SYSTEM_FIELD_KEYS)
  const cpuUsage = en.systemFields.find(field => field.name === 'cpuUsage')
  const memoryUsage = en.systemFields.find(field => field.name === 'memoryUsage')
  assert.ok(cpuUsage)
  assert.ok(memoryUsage)
  assert.match(cpuUsage.detail, /0\.\.1/)
  assert.match(memoryUsage.detail, /0\.\.1/)
  assert.match(scriptApiCatalog('zh-CN').systemFields.find(field => field.name === 'cpuUsage').detail, /整机/)
  assert.match(scriptApiCatalog('zh-CN').systemFields.find(field => field.name === 'memoryUsage').detail, /整机/)
  assert.match(memoryUsage.detail, /used memory \/ total memory/i)
  assert.match(scriptApiCatalog('zh-CN').systemFields.find(field => field.name === 'memoryUsage').detail, /已用内存占总内存/)
  assert.deepEqual(en.requestOptions.map(option => option.name), ['method', 'url', 'headers', 'query', 'body', 'acceptTextJson', 'sign'])
  assert.deepEqual(en.formatHelpers.map(helper => helper.name), ['currency', 'compact', 'percent', 'template'])
  assert.deepEqual(en.colors.map(color => color.name), ['default', 'primary', 'secondary', 'danger', 'warn', 'success'])
})

test('the script API catalog is localized and never carries values or secrets', () => {
  const zh = scriptApiCatalog('zh-CN')
  const en = scriptApiCatalog('en-US')
  assert.match(zh.members.find(member => member.name === 'ctx.params').detail, /参数/)
  assert.match(en.members.find(member => member.name === 'ctx.params').detail, /parameters/)
  for (const entry of [...zh.members, ...zh.systemFields, ...zh.requestOptions, ...zh.formatHelpers, ...zh.colors]) {
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'value'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'secret'), false)
  }
})

test('the script API catalog documents Node capabilities and built-in modules', () => {
  const en = scriptApiCatalog('en-US')
  const zh = scriptApiCatalog('zh-CN')
  assert.deepEqual(en.nodeCapabilities.slice(0, 2).map(entry => entry.name), ['require', 'import'])
  assert.ok(en.nodeCapabilities.some(entry => entry.name === 'process'))
  assert.ok(en.nodeCapabilities.some(entry => entry.name === 'fetch'))
  assert.ok(en.nodeModules.some(entry => entry.name === 'node:fs/promises'))
  assert.match(zh.nodeCapabilities.find(entry => entry.name === 'require').detail, /加载模块/)
  for (const entry of [...zh.nodeCapabilities, ...zh.nodeModules]) {
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'value'), false)
  }
})
