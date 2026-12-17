import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getTemplate,
  materializeDefsFromTemplate,
  materializeTemplateDefs,
  presetTemplates,
  prepareTemplatePlatform,
  templateCatalog,
  templatePlatform,
} from '../src/host/templates/index.ts'
import { createPresets, presetCatalog } from '../src/host/presets/index.ts'
import { validateDef, validatePlatform, validateScripts } from '../src/host/core/validate.ts'
import { buildPlatform, templateDraftOf } from '../src/client/app/platform.ts'

test('template catalog exposes the weather and Ark templates with localized copy', () => {
  const en = templateCatalog('en')
  const zh = templateCatalog('zh-CN')
  assert.deepEqual(en.map(template => template.id), ['wttr', 'ark'])
  assert.equal(en.find(template => template.id === 'wttr').label, 'Weather')
  assert.equal(zh.find(template => template.id === 'wttr').label, '天气')
  assert.equal(en.find(template => template.id === 'ark').label, 'Volcengine Ark')
  assert.equal(zh.find(template => template.id === 'ark').platform.label, '火山方舟')

  const weather = en.find(template => template.id === 'wttr')
  assert.deepEqual(weather.platform.params.map(param => param.key), ['city'])
  assert.deepEqual(weather.defs.map(def => def.id), [
    'weather-current-temp',
    'weather-feels-like',
    'weather-humidity',
    'weather-wind',
    'weather-condition',
    'weather-today-range',
    'weather-tomorrow-range',
  ])
  const ark = en.find(template => template.id === 'ark')
  assert.deepEqual(ark.platform.params.map(param => [param.key, param.type]), [
    ['region', 'select'], ['accessKeyId', 'text'], ['secretAccessKey', 'secret'],
  ])
  assert.equal(ark.platform.params.find(param => param.key === 'secretAccessKey').ref, undefined)
  assert.deepEqual(ark.defs.map(def => def.id), ['ark-session', 'ark-weekly', 'ark-monthly'])
  assert.equal('preset' in en[0], false, 'the internal preset marker is not part of the creation catalog')
})

test('only the weather template is marked as a preset', () => {
  assert.deepEqual(presetTemplates().map(template => template.id), ['wttr'])
  assert.equal(getTemplate('wttr').preset, true)
  assert.equal(getTemplate('ark').preset, undefined)
})

test('template platform and metadata definitions pass save-time validation', () => {
  for (const id of ['wttr', 'ark']) {
    const platform = templatePlatform(id, 'zh')
    const checkedPlatform = validatePlatform(platform, { existing: [], builtin: ['system', 'dsh'] })
    assert.equal(checkedPlatform.ok, true, `${id}: ${checkedPlatform.error?.message ?? ''}`)
    const defs = materializeTemplateDefs(id, platform.id, 'zh')
    const platforms = presetCatalog(createPresets([platform]), 'zh')
    for (const def of defs) {
      const checked = validateDef(def, { platforms })
      assert.equal(checked.ok, true, `${def.id}: ${checked.error?.message ?? ''}`)
    }
  }
})

test('template definitions acquire the selected platform and keep their ids when unused', () => {
  const raw = getTemplate('wttr')
  assert.equal(Object.prototype.hasOwnProperty.call(raw.defs[0], 'platform'), false)
  const defs = materializeTemplateDefs('wttr', 'myweather', 'en')
  assert.ok(defs.every(def => def.platform === 'myweather'))
  assert.deepEqual(defs.map(def => def.id), raw.defs.map(def => def.id))
  assert.equal(defs[0].label, 'Current temperature')
  assert.equal(templatePlatform('wttr', 'zh').params[0].label, '城市（留空按 IP 定位）')
})

test('template scripts read ctx.params and survive platform id changes without rewriting', () => {
  const template = {
    id: 'demo',
    platform: {
      id: 'demo',
      label: 'Demo',
      params: [{ key: 'region', label: 'Region', type: 'script', script: 'async function (ctx) { return await ctx.params.region }' }],
    },
    defs: [{
      id: 'demo-usage',
      label: 'Usage',
      script: 'async function (ctx) { return String(await ctx.params.region) }',
      display: { type: 'text' },
    }],
  }
  const prepared = prepareTemplatePlatform(template, {
    id: 'custom',
    label: 'Custom',
    params: [{ key: 'region', label: 'Region', type: 'script' }],
  }, 'en')
  assert.equal(prepared.ok, true)
  assert.equal(prepared.platform.params[0].script, 'async function (ctx) { return await ctx.params.region }')
  const defs = materializeDefsFromTemplate(template, 'custom', 'en')
  assert.equal(defs[0].platform, 'custom')
  assert.equal(defs[0].script, 'async function (ctx) { return String(await ctx.params.region) }')
})

test('materialized template definitions compile as scripts', async () => {
  for (const id of ['wttr', 'ark']) {
    for (const def of materializeTemplateDefs(id, id, 'en')) {
      assert.deepEqual(await validateScripts(def), { ok: true })
    }
  }
})

test('template platforms regenerate secret references from the final platform id', () => {
  const template = getTemplate('ark')
  const prepared = prepareTemplatePlatform(template, {
    id: 'myark',
    label: 'My Ark',
    params: [
      { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
      { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: '' },
      { key: 'secretAccessKey', label: 'SecretAccessKey', type: 'secret' },
    ],
  }, 'en')
  assert.equal(prepared.ok, true)
  assert.equal(prepared.platform.params.find(param => param.key === 'secretAccessKey').ref, 'IC_myark_SECRETACCESSKEY')
})

test('template platform compatibility checks parameter keys and types', () => {
  const template = getTemplate('wttr')
  const wrongKey = prepareTemplatePlatform(template, {
    id: 'weather2',
    label: 'Weather',
    params: [{ key: 'town', label: 'Town', type: 'text', value: '' }],
  }, 'en')
  assert.equal(wrongKey.ok, false)
  assert.equal(wrongKey.error.code, 'template-mismatch')
  const wrongType = prepareTemplatePlatform(template, {
    id: 'weather2',
    label: 'Weather',
    params: [{ key: 'city', label: 'City', type: 'boolean', value: false }],
  }, 'en')
  assert.equal(wrongType.ok, false)
  assert.equal(wrongType.error.code, 'template-mismatch')
})

test('a preset occupying wttr makes the weather template suggest a free, valid id', () => {
  const template = templateCatalog('zh-CN').find(entry => entry.id === 'wttr')
  const draft = templateDraftOf(template, ['system', 'dsh', 'wttr'])
  assert.equal(draft.id, 'wttr-2')
  const built = buildPlatform(draft)
  const checked = validatePlatform(built, { existing: [{ id: 'wttr' }], builtin: ['system', 'dsh'] })
  assert.equal(checked.ok, true, checked.ok === false ? checked.error.message : '')
  const duplicate = validatePlatform({ ...built, id: 'wttr' }, { existing: [{ id: 'wttr' }], builtin: ['system', 'dsh'] })
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')
})
