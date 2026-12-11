import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const theme = readFileSync(new URL('../src/client/app/arco-theme.css', import.meta.url), 'utf8')
const modules = {
  card: readFileSync(new URL('../src/client/components/CardModal/index.module.css', import.meta.url), 'utf8'),
  meta: readFileSync(new URL('../src/client/components/MetaModal/index.module.css', import.meta.url), 'utf8'),
  platform: readFileSync(new URL('../src/client/components/PlatformModal/index.module.css', import.meta.url), 'utf8'),
}

test('the editor modal never exceeds 80% of the viewport', () => {
  const rule = theme.match(/\.dsh-ip-arco \.arco-modal\.dsh-ip-dialog\s*\{([^}]*)\}/)?.[1] ?? ''
  assert.ok(rule, 'the dialog modal rule exists')
  assert.match(rule, /max-height: 80vh/)
})

test('every dialog body caps itself and owns the scrollbar', () => {
  for (const [name, css] of Object.entries(modules)) {
    const block = css.match(/\.dialog\{([^}]*)\}/)?.[1] ?? ''
    assert.match(block, /max-height:calc\(80vh - 190px\)/, `${name} dialog is bounded below the modal cap`)
    assert.match(block, /overflow:auto/, `${name} dialog owns the scrollbar`)
    assert.match(block, /overscroll-behavior:contain/, `${name} dialog does not chain the scroll`)
    assert.match(block, /scrollbar-gutter:stable/, `${name} dialog keeps a stable gutter`)
  }
})