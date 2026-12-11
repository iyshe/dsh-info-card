import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateDataV2 } from '../src/host/core/migrate.ts'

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
        id: 'volc', label: 'Volc', preset: 'volcengine', interface: 'coding-plan-quota', fields: { includeBonus: true },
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