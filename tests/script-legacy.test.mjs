import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeLegacyScriptSource, normalizeLegacyScripts } from '../src/host/core/script-legacy.ts'
import { formatScriptSource } from '../src/host/core/script-format.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { validateScripts } from '../src/host/core/validate.ts'

const OLD_PRELUDE = `const __legacyError = (name, message) => { const error = new Error(message); error.name = name; error.code = name; return error; };
const __maybeNum = (value) => value;
const __num = (value) => value;
const __bool = (value) => value;
const __extract = (root, segments, path) => root;
const __reqParam = async (name) => name;
const __reqEnv = (name) => name;`

const OLD_SCRIPT = `async function (ctx) {
${OLD_PRELUDE}
const region = await __reqParam("region")
return __bool(region) ? String(__num(region)) : __maybeNum(__fields.limit) ?? __extract(region, [], "$")
}`

test('the old prelude is removed and helper calls move to ctx.util', () => {
  const normalized = normalizeLegacyScriptSource(OLD_SCRIPT)
  assert.doesNotMatch(normalized, /const __legacyError|const __reqParam/)
  assert.doesNotMatch(normalized, /\b__(?:legacyError|maybeNum|num|bool|extract|reqParam|reqEnv)\b/)
  assert.match(normalized, /ctx\.util\.requireParam\("region"\)/)
  assert.match(normalized, /ctx\.util\.boolean\(region\)/)
  assert.match(normalized, /ctx\.util\.number\(region\)/)
  assert.match(normalized, /ctx\.util\.maybeNumber\(/)
  assert.match(normalized, /ctx\.util\.extract\(/)
  assert.equal(normalizeLegacyScriptSource(normalized), normalized, 'normalization is idempotent')
})

test('a formatted prelude is cleaned up as well', () => {
  const formatted = formatScriptSource(OLD_SCRIPT)
  const normalized = normalizeLegacyScriptSource(formatted)
  assert.doesNotMatch(normalized, /const __legacyError/)
  assert.match(normalized, /ctx\.util\.requireParam\("region"\)/)
})

test('old top-level ctx functions and format helpers move to their namespaces', () => {
  const source = 'async function (ctx) { const balance = await ctx.dshBalance(true); const usage = await ctx.dshUsage("account", "today", "cost"); const md5 = await ctx.md5("a"); const text = ctx.format.currency(1); const number = ctx.legacy.num("2"); const location = await ctx.getIp(); return [balance, usage, md5, text, number, location] }'
  const normalized = normalizeLegacyScriptSource(source)
  assert.match(normalized, /ctx\.integration\.dsh\.balance\(true\)/)
  assert.match(normalized, /ctx\.integration\.dsh\.usage\("account"/)
  assert.match(normalized, /ctx\.util\.md5\("a"\)/)
  assert.match(normalized, /ctx\.util\.format\.currency\(1\)/)
  assert.match(normalized, /ctx\.util\.number\("2"\)/)
  assert.match(normalized, /ctx\.util\.getIp\(\)/)
})

test('stored ctx.weather calls become request-based expressions', () => {
  const source = 'async function (ctx) { return await ctx.weather("上海", "humidity") }'
  const normalized = normalizeLegacyScriptSource(source)
  assert.doesNotMatch(normalized, /ctx\.weather/)
  assert.match(normalized, /ctx\.request\(/)
  assert.match(normalized, /wttr\.in/)
})

test('the previous Ark integration path is renamed during normalization', () => {
  const source = 'async function (ctx) { const usage = await ctx.integration.ark.usage("session", "used"); return usage.value / usage.limit }'
  const normalized = normalizeLegacyScriptSource(source)
  assert.match(normalized, /ctx\.integration\.ark\.codingPlanUsage\("session", "used"\)/)
  assert.doesNotMatch(normalized, /ctx\.integration\.ark\.usage/)
})

test('normalized legacy scripts still compile', async () => {
  const normalized = normalizeLegacyScriptSource(OLD_SCRIPT)
  assert.deepEqual(await validateScripts({ script: normalized }), { ok: true })
})

test('a store cleanup rewrites definitions and platform script parameters once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-legacy-'))
  const store = new MetricsStore(dir)
  store.definePlatform({
    id: 'demo', label: 'Demo', builtin: false,
    params: [{ key: 'region', label: 'Region', type: 'script', script: OLD_SCRIPT }],
  })
  store.define({
    id: 'legacy', label: 'Legacy', platform: 'demo',
    script: OLD_SCRIPT, display: { type: 'text' },
  })
  assert.equal(normalizeLegacyScripts(store), 2)
  assert.match(store.defs[0].script, /ctx\.util\.requireParam/)
  assert.match(store.platforms[0].params[0].script, /ctx\.util\.requireParam/)
  assert.equal(normalizeLegacyScripts(store), 0)
  assert.equal(normalizeLegacyScriptSource('async function (ctx) { return 1 }'), 'async function (ctx) { return 1 }')
})
