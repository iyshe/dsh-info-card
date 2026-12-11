import test from 'node:test'
import assert from 'node:assert/strict'
import { findGlobalSelectors, processVendorCss, scopeSelector, splitSelectors } from '../scripts/vendor-css.mjs'

const RAW = `/*! normalize.css v8.0.1 | MIT License */
body{--red-6:245,63,63;--primary-6:22,93,255}
body,html{line-height:1.5;font-family:Inter,sans-serif}
body{margin:0;padding:0}
h1{font-size:2em;margin:.67em 0}
[type=checkbox],[type=radio]{box-sizing:border-box;padding:0}
.arco-btn{color:var(--color-text-1)}
.arco-btn:hover .arco-icon{color:red}
@media (max-width: 500px){.arco-modal{width:100%}h1{font-size:1.5em}}
@keyframes arco-spin{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}
@font-face{font-family:arco;src:url(arco.woff2)}`

test('selector lists split on top-level commas only', () => {
  assert.deepEqual(splitSelectors('.a:not(.b, .c), .d'), ['.a:not(.b, .c)', '.d'])
  assert.deepEqual(splitSelectors('.a'), ['.a'])
})

test('document-level selectors are rewritten into the plugin scope', () => {
  assert.equal(scopeSelector('body'), '.dsh-ip-arco')
  assert.equal(scopeSelector('body[arco-theme=dark]'), '.dsh-ip-arco[arco-theme=dark]')
  assert.equal(scopeSelector(':root'), '.dsh-ip-arco')
  assert.equal(scopeSelector('.arco-btn'), '.arco-btn')
  assert.equal(scopeSelector('h1'), undefined)
  assert.equal(scopeSelector('[type=checkbox]'), undefined)
  assert.equal(scopeSelector('*'), undefined)
})

test('variables survive, normalize resets do not', () => {
  const processed = processVendorCss(RAW)
  assert.match(processed, /^\.dsh-ip-arco\{--red-6:245,63,63/)
  assert.match(processed, /\.dsh-ip-arco,\.dsh-ip-arco\{line-height:1\.5/)
  assert.match(processed, /\.arco-btn\{color:var\(--color-text-1\)\}/)
  assert.match(processed, /\.arco-btn:hover \.arco-icon\{/)
  assert.match(processed, /@keyframes arco-spin\{/)
  for (const leaked of ['html', 'h1{', 'margin:.67em', '[type=checkbox]', '@font-face']) {
    assert.equal(processed.includes(leaked), false, `processed css still contains ${leaked}`)
  }
})

test('media queries keep component rules and drop element rules', () => {
  const processed = processVendorCss(RAW)
  assert.match(processed, /@media \(max-width: 500px\)\{\.arco-modal\{width:100%\}\}/)
  assert.equal(processed.includes('font-size:1.5em'), false)
})

test('global selectors are detected before processing and gone after', () => {
  assert.ok(findGlobalSelectors(RAW).includes('body'))
  assert.ok(findGlobalSelectors(RAW).includes('html'))
  assert.deepEqual(findGlobalSelectors(processVendorCss(RAW)), [])
})

test('processing an empty stylesheet yields no injection', () => {
  assert.equal(processVendorCss(''), '')
  assert.deepEqual(findGlobalSelectors(''), [])
})