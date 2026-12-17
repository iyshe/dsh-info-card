import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DICT } from '../src/client/app/i18n.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, found)
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(path)
  }
  return found
}

test('every literal t() key exists in both dictionaries', () => {
  const files = walk(join(root, 'src', 'client')).filter(file => !file.endsWith('i18n.ts'))
  const keys = new Set()
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/\bt\('([^']+)'\)/g)) keys.add(match[1])
  }
  assert.ok(keys.size > 0)
  const missingZh = [...keys].filter(key => DICT.zh[key] === undefined)
  const missingEn = [...keys].filter(key => DICT.en[key] === undefined)
  assert.deepEqual(missingZh, [], 'Chinese dictionary covers every literal key')
  assert.deepEqual(missingEn, [], 'English dictionary covers every literal key')
})

test('both dictionaries expose the same key set', () => {
  const zh = Object.keys(DICT.zh).sort()
  const en = Object.keys(DICT.en).sort()
  assert.deepEqual(zh.filter(key => !en.includes(key)), [], 'no Chinese-only keys')
  assert.deepEqual(en.filter(key => !zh.includes(key)), [], 'no English-only keys')
})

test('user-facing copy never uses the retired interface term', () => {
  for (const [locale, dictionary] of Object.entries(DICT)) {
    for (const [key, value] of Object.entries(dictionary)) {
      if (typeof value !== 'string') continue
      assert.doesNotMatch(value, /接口|interface/i, `${locale}.${key} still says interface`)
    }
  }
})

test('the preset platform tag and editable hint are localized', () => {
  assert.equal(DICT.zh.presetPlatform, '预置')
  assert.equal(DICT.en.presetPlatform, 'Preset')
  assert.match(DICT.zh.builtinPlatformHint, /预置平台随插件预先创建，可编辑、可删除/)
  assert.match(DICT.en.builtinPlatformHint, /Preset platforms come with the plugin and stay editable and deletable/)
})
