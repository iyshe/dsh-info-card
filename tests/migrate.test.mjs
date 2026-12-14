import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateDataV2, migrateDataV3 } from '../src/host/core/migrate.ts'

function writeV1(dir) {
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 1,
    settings: { refreshMinIntervalMs: 180_000, timeoutMs: 8000, allowHttp: false },
    defs: [
      {
        id: 'keep', label: 'Time', preset: 'system', interface: 'clock', fields: { mode: 'time', nope: 'x' },
        format: { kind: 'text', live: 'time' }, display: { type: 'text' }, extract: { value: '$' },
      },
      {
        id: 'custom-1', label: 'Old', preset: 'custom', interface: 'http', fields: {},
        format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
        request: { url: 'https://example.com/a', method: 'GET', auth: { type: 'none' } },
      },
      {
        id: 'volc', label: 'Volc', preset: 'system', interface: 'public-ip', fields: { nope: 'x' },
        format: { kind: 'link' }, display: { type: 'link' }, link: { url: 'https://example.com/usage' },
      },
    ],
    seeded: true,
  }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1,
    revision: 7,
    zones: { 'top-right': { offsetX: 16, offsetY: 16 } },
    cards: [
      { id: 'c1', zone: 'top-right', metrics: ['keep', 'custom-1'], layout: 'rows' },
      { id: 'c2', zone: 'top-right', metrics: ['custom-1'], layout: 'rows' },
      { id: 'c3', zone: 'top-right', metrics: ['volc'], layout: 'inline' },
    ],
    seeded: true,
  }))
}

test('migration removes custom metadata, keeps the archive and normalizes cards', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeV1(dir)
  const report = migrateDataV2(dir)
  assert.deepEqual(report, { migrated: true, customCount: 1, removedCards: 1 })

  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 2)
  assert.deepEqual(metrics.defs.map(def => def.id), ['keep', 'volc'])
  assert.deepEqual(metrics.defs[0].fields, { mode: 'time' }, 'undeclared fields are pruned')
  assert.deepEqual(metrics.defs[1].fields, {}, 'platforms with no declared fields keep none')
  assert.equal(Object.prototype.hasOwnProperty.call(metrics.settings, 'refreshMinIntervalMs'), false)
  assert.equal(metrics.seeded, true)

  const archive = JSON.parse(readFileSync(join(dir, 'legacy-custom.json'), 'utf8'))
  assert.deepEqual(archive.defs.map(def => def.id), ['custom-1'])
  assert.equal(archive.defs[0].request.url, 'https://example.com/a')

  const backups = ['metrics.pre-platforms.json', 'layout.pre-platforms.json']
  for (const file of backups) {
    assert.ok(existsSync(join(dir, file)), `${file} exists`)
    assert.equal(JSON.parse(readFileSync(join(dir, file), 'utf8')).version, 1)
  }

  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.equal(layout.version, 2)
  assert.deepEqual(layout.cards.map(card => card.id), ['c1', 'c3'])
  assert.deepEqual(layout.cards[0].rows, [{ cells: [{ metric: 'keep' }] }])
  assert.deepEqual(layout.cards[1].rows, [{ cells: [{ metric: 'volc' }] }])
  assert.equal(Object.prototype.hasOwnProperty.call(layout.cards[0], 'metrics'), false)
})

test('migration is idempotent: a second run changes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeV1(dir)
  migrateDataV2(dir)
  const files = ['metrics.json', 'layout.json', 'legacy-custom.json']
  const before = files.map(file => readFileSync(join(dir, file), 'utf8'))
  const second = migrateDataV2(dir)
  assert.equal(second.migrated, false)
  assert.deepEqual(files.map(file => readFileSync(join(dir, file), 'utf8')), before)
})

test('a fresh directory is untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  const report = migrateDataV2(dir)
  assert.equal(report.migrated, false)
  assert.equal(existsSync(join(dir, 'metrics.json')), false)
  assert.equal(existsSync(join(dir, 'legacy-custom.json')), false)
})

test('migration without custom definitions still normalizes the layout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ version: 1, settings: {}, defs: [], seeded: true }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1,
    revision: 2,
    zones: {},
    cards: [{ id: 'c1', zone: 'top-right', metrics: ['a', 'b'], layout: 'inline' }],
  }))
  const report = migrateDataV2(dir)
  assert.deepEqual(report, { migrated: true, customCount: 0, removedCards: 0 })
  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.deepEqual(layout.cards[0].rows, [{ cells: [{ metric: 'a' }, { metric: 'b' }] }])
  assert.equal(existsSync(join(dir, 'legacy-custom.json')), false)
})
test('migration v3 moves each interface request into the metadata item', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v3-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 2,
    settings: { timeoutMs: 8000, allowHttp: false },
    platforms: [{
      id: 'quotes', label: 'Quotes', baseUrl: 'https://api.example.com',
      auth: { type: 'none' },
      params: [{ key: 'region', label: 'Region', type: 'text', value: 'cn' }],
      interfaces: [{
        id: 'price', label: 'Price', method: 'GET', path: '/v1/{symbol}',
        query: { region: '{region}', period: '{period}' },
        fields: [{ id: 'symbol', label: 'Symbol', type: 'text' }, { id: 'period', label: 'Period', type: 'text' }],
      }],
    }],
    defs: [
      {
        id: 'q1', label: 'Quote', preset: 'quotes', interface: 'price', fields: { symbol: 'AAPL', period: '1d' },
        format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.price' },
      },
      { id: 'builtin', label: 'Time', preset: 'system', interface: 'clock', fields: { mode: 'time' } },
    ],
    seeded: true,
  }))

  const report = migrateDataV3(dir)
  assert.deepEqual(report, { migrated: true, requests: 1 })
  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 3)
  assert.equal(metrics.platforms[0].interfaces, undefined, 'the platform keeps only its connection')
  assert.deepEqual(metrics.platforms[0].params[0], { key: 'region', label: 'Region', type: 'text', value: 'cn' })

  const moved = metrics.defs.find(def => def.id === 'q1')
  assert.equal(moved.interface, undefined)
  assert.equal(moved.fields, undefined)
  assert.deepEqual(moved.request, { method: 'GET', path: '/v1/AAPL', query: { region: 'cn', period: '1d' } })

  const builtin = metrics.defs.find(def => def.id === 'builtin')
  assert.equal(builtin.interface, 'clock', 'built-in readouts keep their interface selector')
  assert.ok(existsSync(join(dir, 'metrics.pre-v3.json')), 'the previous file is backed up')

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(migrateDataV3(dir), { migrated: false, requests: 0 }, 'the second run is a no-op')
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})
