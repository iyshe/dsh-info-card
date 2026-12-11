import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { classNamesFrom, cssModulesPlugin } from '../scripts/build.mjs'

test('lightningcss class descriptors become plain class-name strings', () => {
  const map = classNamesFrom({
    handle: { name: 'dsh-ip-handle-abc', composes: [], isReferenced: false },
    card: { name: 'dsh-ip-card-abc', composes: [], isReferenced: false },
  })
  assert.deepEqual(map, {
    card: 'dsh-ip-card-abc',
    handle: 'dsh-ip-handle-abc',
  })
  assert.deepEqual(classNamesFrom(), {})
})

test('the CSS Modules plugin default-exports class strings, not descriptors', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-css-modules-'))
  try {
    writeFileSync(join(dir, 'box.module.css'), '.card{color:red}\n.card .handle{opacity:0}\n')
    writeFileSync(join(dir, 'entry.js'), "import css from './box.module.css'\nexport default css\n")
    const result = await build({
      absWorkingDir: dir,
      entryPoints: [join(dir, 'entry.js')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      loader: { '.css': 'text' },
      plugins: [cssModulesPlugin('@test/pkg')],
      logLevel: 'silent',
    })
    const code = result.outputFiles[0].text
    assert.match(code, /data-plugin-css/, 'the stylesheet is injected at module load')
    const loaded = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
    const classes = loaded.default
    assert.equal(typeof classes.card, 'string', 'className must be a string')
    assert.equal(typeof classes.handle, 'string')
    assert.match(classes.card, /^dsh-ip-card-[A-Za-z0-9_-]+$/)
    assert.match(classes.handle, /^dsh-ip-handle-[A-Za-z0-9_-]+$/)
    assert.notEqual(classes.card, classes.handle, 'locals in one file stay distinct')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})