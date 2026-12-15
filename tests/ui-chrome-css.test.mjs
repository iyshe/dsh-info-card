/** Visual-review regressions: host-native page chrome, rows, controls and tooltips. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const kit = read('../src/client/components/PageParts/index.module.css')
const metrics = read('../src/client/pages/MetricsPage/index.module.css')
const platforms = read('../src/client/pages/PlatformsPage/index.module.css')
const theme = read('../src/client/app/arco-theme.css')
const cardEditor = read('../src/client/components/CardModal/index.module.css')

test('the sticky tab bar covers the whole column above scrolled content', () => {
  const bar = kit.match(/\.tabbar\{([^}]*)\}/)?.[1] ?? ''
  assert.match(bar, /position:sticky/)
  assert.match(bar, /top:0(?=[;}])/, 'the bar sticks to the top of the scroll viewport')
  assert.doesNotMatch(bar, /frame-top-clearance/, 'the Windows caption row is already reserved by the frame')
  assert.match(bar, /width:100%/, 'the bar spans the whole column')
  assert.match(bar, /align-self:stretch/, 'and is not shrink-wrapped to the tabs')
  assert.match(bar, /background:var\(--dsw-alias-bg-base\)/, 'and hides content underneath')
  assert.match(bar, /z-index:5/)
  assert.match(kit, /\.tabbar :global\(\.arco-tabs-content\)\{display:none\}/, 'the external page pane is the only pane')
  assert.doesNotMatch(kit, /\[data-platform='darwin'\] \.tabbar/, 'the sticky offset is the same on every platform')
  const panel = read('../src/client/pages/PanelPage/index.module.css')
  const scroller = panel.match(/\.scroll\{([^}]*)\}/)?.[1] ?? ''
  assert.match(scroller, /padding:0 clamp\(24px, 4vw, 48px\) 48px/, 'the scroll container carries no top padding')
  const column = panel.match(/\.col\{([^}]*)\}/)?.[1] ?? ''
  assert.match(column, /padding-top:28px/, 'the top inset moved onto the page column')
  assert.match(panel, /\[data-platform='darwin'\] \.col\{padding-top:calc\(28px \+ var\(--dsh-frame-top-clearance, 0px\)\)\}/)
})

test('list items are restyled through the component item wrapper, not left at library defaults', () => {
  for (const [name, css] of [['metrics', metrics], ['platforms', platforms]]) {
    assert.match(css, /:global\(\.arco-list-item\)\.row\{[^}]*padding:0 8px/, `${name} overrides the library item padding`)
    assert.match(css, /:global\(\.arco-list-item-content\)\{[^}]*display:flex[^}]*align-items:center/, `${name} lays the row content out in one line`)
    assert.match(css, /:global\(\.arco-list-item\)\.row[^{]*:hover\{[^}]*var\(--dsw-alias-interactive-bg-hover\)/, `${name} uses the host hover fill`)
    assert.match(css, /\.rows:global\(\.arco-list\)\{[^}]*border:0/, `${name} drops the library list border`)
  }
})

test('form controls use the host surface, border and focus ring', () => {
  assert.match(theme, /--color-text-3: var\(--dsw-alias-label-tertiary\)/)
  assert.match(theme, /--color-tooltip-bg: var\(--dsw-alias-tooltip-bg\)/, 'tooltip uses the host tooltip surface')
  assert.match(theme, /\.dsh-ip-arco \.arco-input,[\s\S]*?background-color: var\(--dsw-alias-bg-layer-1\)/)
  assert.match(theme, /\.dsh-ip-arco \.arco-input,[\s\S]*?border: 0\.5px solid var\(--dsw-alias-border-l4\)/)
  assert.match(theme, /border-radius: var\(--dsw-radius-md, 8px\)/)
  assert.match(theme, /\.dsh-ip-arco \.arco-input:focus,[\s\S]*?\.dsh-ip-arco \.arco-select-focused \.arco-select-view \{[^}]*border-color: var\(--dsw-alias-state-business-primary\)[^}]*box-shadow: none/, 'focus is one business-colour border, no ring')
  assert.doesNotMatch(theme, /\.dsh-ip-arco \.arco-input:focus-visible,[\s\S]*?outline: var\(--dsw-focus-ring-width/, 'inputs do not get an outline ring')
  assert.match(theme, /--color-fill-2: var\(--dsw-alias-interactive-bg-hover\)/, 'hover fills match the host')
  assert.match(theme, /\.dsh-ip-arco \.arco-empty-image\{display:none\}/)
  assert.match(theme, /\.dsh-ip-arco \.arco-tooltip-content\{[^}]*font-size:12px/)
})

test('card editor fields are inline with their labels and keep compact control sizes', () => {
  const field = cardEditor.match(/\.cellfield\{([^}]*)\}/)?.[1] ?? ''
  assert.match(field, /display:flex/, 'label and control share one flex row')
  assert.match(field, /align-items:center/)
  assert.match(field, /gap:4px/)
  const label = cardEditor.match(/\.cellfieldlabel\{([^}]*)\}/)?.[1] ?? ''
  assert.match(label, /flex:none/)
  assert.match(label, /white-space:nowrap/)
  assert.doesNotMatch(label, /min-width:/, 'the label takes only its text width')
  const chip = cardEditor.match(/\.cellchip\{([^}]*)\}/)?.[1] ?? ''
  assert.match(chip, /gap:3px/)
  assert.match(chip, /padding:3px 4px 4px/)
  assert.doesNotMatch(theme, /height: 32px/, 'controls keep the library size classes for compact cells')
  assert.match(theme, /Sizes stay with the library's `size` classes/)
})
