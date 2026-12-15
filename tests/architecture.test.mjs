import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const IMPORT_PATTERN = /^import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm
const PURE = new Set([
  'src/client/app/constants.ts',
  'src/client/app/docking.ts',
  'src/client/app/i18n.ts',
  'src/client/app/format.ts',
  'src/client/app/placement-presets.ts',
  'src/client/app/cards.ts',
  'src/client/app/card-editor.ts',
  'src/client/app/platform.ts',
  'src/client/app/references.ts',
  'src/client/app/styles.ts',
  'src/client/components/style.ts',
  'src/client/ui/preview.ts',
])
const ADAPTERS = new Set(['dsh', 'system', 'wttr', 'volcengine-ark'])
const stem = file => file.split('/').pop().replace(/\.[^.]+$/, '')
const pageOf = file => file.startsWith('src/client/pages/') ? file.split('/')[3] : undefined

function relativePath(absolute) {
  return absolute.slice(root.length + 1).split(sep).join('/')
}

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, found)
    else if (/\.(js|ts|tsx|css|json)$/.test(entry.name)) found.push(path)
  }
  return found
}

function importsOf(text) {
  return [...text.matchAll(IMPORT_PATTERN)].map(match => match[1])
}

function resolveRelative(file, specifier) {
  const parts = file.split('/').slice(0, -1)
  for (const part of specifier.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('/')
}

/** Style modules shared by several folders; every other module must sit next to its importer. */
const SHARED_STYLE_MODULES = new Set([
  'src/client/components/CardKit/kit.module.css',
  'src/client/components/PageParts/index.module.css',
])

/** Read the value of a `className=` attribute: a quoted string or a brace expression. */
function classNameValueAt(text, index) {
  let i = index
  while (i < text.length && /\s/.test(text[i])) i++
  const opener = text[i]
  if (opener === '"' || opener === "'") {
    const end = text.indexOf(opener, i + 1)
    return end < 0 ? undefined : text.slice(i + 1, end)
  }
  if (opener !== '{') return undefined
  let depth = 0
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++
    else if (text[j] === '}') {
      depth--
      if (depth === 0) return text.slice(i + 1, j)
    }
  }
  return undefined
}

/** @returns {string[]} className attributes that still hardcode a plugin class name */
export function classNameViolationsFor(entries) {
  const violations = []
  for (const { path, text } of entries) {
    if (!/\.(tsx?|jsx?)$/.test(path)) continue
    for (const match of text.matchAll(/className=/g)) {
      const value = classNameValueAt(text, match.index + match[0].length)
      if (value?.includes('dsh-ip-')) violations.push(`${path} hardcodes a plugin class in className`)
    }
    const selectorPattern = /(?:closest\??\.?|querySelector(?:All)?|matches)\(\s*['"`]([^'"`]*dsh-ip-[^'"`]*)|classList\.(?:add|remove|toggle|contains)\(\s*['"`]([^'"`]*dsh-ip-[^'"`]*)/g
    for (const match of text.matchAll(selectorPattern)) {
      const selector = match[1] ?? match[2] ?? ''
      if (selector.includes('dsh-ip-arco')) continue
      violations.push(`${path} hardcodes a plugin class in a DOM selector`)
    }
  }
  return violations
}

/** @returns {string[]} global stylesheet rules that are not public tokens */
export function globalStyleViolationsFor(entries) {
  const violations = []
  for (const { path, text } of entries) {
    if (!path.endsWith('/app/global.css')) continue
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '')
    if (/@(?:media|supports|import)/.test(stripped)) violations.push(`${path} carries an at-rule`)
    const blocks = [...stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    if (blocks.length === 0) violations.push(`${path} declares no public token`)
    for (const [, selector, body] of blocks) {
      if (selector.trim() !== ':root') violations.push(`${path} has a non-token selector: ${selector.trim()}`)
      for (const declaration of body.split(';').map(item => item.trim()).filter(Boolean)) {
        if (!declaration.startsWith('--')) violations.push(`${path} has a non-token declaration: ${declaration}`)
      }
    }
  }
  return violations
}

/** @returns {string[]} style modules that are missing, orphaned or owned from another folder */
export function modulePlacementViolationsFor(entries) {
  const violations = []
  const importers = new Map()
  for (const { path, text } of entries) {
    for (const specifier of importsOf(text)) {
      if (!specifier.endsWith('.module.css')) continue
      const target = resolveRelative(path, specifier)
      if (!importers.has(target)) importers.set(target, new Set())
      importers.get(target).add(path)
    }
  }
  for (const { path } of entries) {
    if (!path.endsWith('.module.css')) continue
    const owners = importers.get(path)
    if (owners === undefined || owners.size === 0) {
      violations.push(`${path} is not imported by any module`)
      continue
    }
    for (const owner of owners) {
      const sameFolder = path.slice(0, path.lastIndexOf('/')) === owner.slice(0, owner.lastIndexOf('/'))
      if (!sameFolder && !SHARED_STYLE_MODULES.has(path)) {
        violations.push(`${path} is imported from ${owner} (module must sit next to its code)`)
      }
    }
  }
  return violations
}

/** @returns {string[]} human-readable architecture violations */
export function violationsFor(entries) {
  const paths = new Set(entries.map(entry => entry.path))
  const violations = []
  for (const { path, text } of entries) {
    for (const specifier of importsOf(text)) {
      if (specifier.startsWith('.')) {
        const target = resolveRelative(path, specifier)
        if (!paths.has(target)) {
          violations.push(`${path} imports missing module ${specifier}`)
          continue
        }
        if (path.startsWith('src/client/pages/') && target.startsWith('src/client/pages/')) {
          const from = pageOf(path)
          const to = pageOf(target)
          const allowed = from === 'BuilderPage' || (from === 'PanelPage' && to === 'BuilderPage')
          if (from !== to && !allowed) violations.push(`${path} imports ${specifier} (page-to-page import)`)
        }
        if ((path.startsWith('src/client/components/') || path.startsWith('src/client/ui/')) && target.startsWith('src/client/pages/')) {
          violations.push(`${path} imports ${specifier} (component importing a page)`)
        }
        if (path.startsWith('src/host/presets/') && stem(path) !== 'index' && target.startsWith('src/host/presets/')) {
          const to = stem(target)
          if (ADAPTERS.has(to) || to === 'index') violations.push(`${path} imports ${specifier} (adapter-to-adapter import)`)
        }
      } else if (PURE.has(path) && (specifier === 'react' || specifier === 'react-dom')) {
        violations.push(`${path} imports ${specifier} (pure module must stay React-free)`)
      }
    }
    if (PURE.has(path) && /\b(document|window)\./.test(text)) {
      violations.push(`${path} touches the DOM (pure module must stay DOM-free)`)
    }
  }
  return violations
}

function realTree() {
  return [...walk(join(root, 'src', 'client')), ...walk(join(root, 'src', 'host'))]
    .map(file => ({ path: relativePath(file), text: readFileSync(file, 'utf8') }))
}

test('the real source tree satisfies the layer rules', () => {
  assert.deepEqual(violationsFor(realTree()), [])
})

test('the checker catches page-to-page and component-to-page imports', () => {
  const entries = [
    { path: 'src/client/pages/MetricsPage/index.tsx', text: "import { CardsPage } from '../CardsPage/index.tsx'" },
    { path: 'src/client/pages/CardsPage/index.tsx', text: 'export const CardsPage = 1' },
    { path: 'src/client/components/CardView/index.tsx', text: "import { MetricsPage } from '../../pages/MetricsPage/index.tsx'" },
    { path: 'src/client/pages/MetricsPage/index.tsx', text: 'export const MetricsPage = 1' },
  ]
  const violations = violationsFor(entries).join('\n')
  assert.match(violations, /page-to-page import/)
  assert.match(violations, /component importing a page/)
})

test('the checker catches pure-module React/DOM use and adapter coupling', () => {
  const entries = [
    { path: 'src/client/app/constants.ts', text: "import React from 'react'\nwindow.alert('x')" },
    { path: 'src/host/presets/dsh.ts', text: "import { system } from './system.ts'" },
    { path: 'src/host/presets/system.ts', text: 'export const system = 1' },
  ]
  const violations = violationsFor(entries).join('\n')
  assert.match(violations, /pure module must stay React-free/)
  assert.match(violations, /pure module must stay DOM-free/)
  assert.match(violations, /adapter-to-adapter import/)
})

test('the checker catches an unresolved relative import', () => {
  const entries = [{ path: 'src/client/pages/PanelPage/index.tsx', text: "import { Nope } from './Nope.ts'" }]
  assert.match(violationsFor(entries).join('\n'), /missing module/)
})

test('the global stylesheet only declares public tokens', () => {
  assert.deepEqual(globalStyleViolationsFor(realTree()), [])
})

test('component styles live in modules next to the code that imports them', () => {
  assert.deepEqual(modulePlacementViolationsFor(realTree()), [])
})

test('no JSX hardcodes a plugin class name', () => {
  assert.deepEqual(classNameViolationsFor(realTree()), [])
})

test('the style guards catch a stray global rule, literal class and misplaced module', () => {
  const globalEntry = {
    path: 'src/client/app/global.css',
    text: ':root { --dsh-ip-chip-min-height: 28px; }\n.dsh-ip-card { color: red; }\n@media (max-width: 640px) { :root { --x: 1px; } }',
  }
  assert.match(globalStyleViolationsFor([globalEntry]).join('\n'), /non-token selector/)
  assert.match(globalStyleViolationsFor([globalEntry]).join('\n'), /at-rule/)
  assert.match(globalStyleViolationsFor([{ path: 'src/client/app/global.css', text: ':root { color: red; }' }]).join('\n'), /non-token declaration/)

  const jsxEntry = {
    path: 'src/client/components/CardView/index.tsx',
    text: '<div className="dsh-ip-card" />',
  }
  assert.match(classNameViolationsFor([jsxEntry]).join('\n'), /hardcodes a plugin class/)
  const expressionEntry = {
    path: 'src/client/components/CardView/index.tsx',
    text: '<div className={`dsh-ip-card ${extra}`} />',
  }
  assert.match(classNameViolationsFor([expressionEntry]).join('\n'), /hardcodes a plugin class/)
  const selectorEntry = {
    path: 'src/client/components/CardView/index.tsx',
    text: "if (event.target.closest?.('.dsh-ip-handle')) return\ncardElement?.classList.add('dsh-ip-card-source')",
  }
  assert.match(classNameViolationsFor([selectorEntry]).join('\n'), /DOM selector/)
  const arcoEntry = {
    path: 'src/client/components/PageParts/index.tsx',
    text: "if (target?.closest?.('.dsh-ip-arco')) return",
  }
  assert.deepEqual(classNameViolationsFor([arcoEntry]), [])

  const placement = modulePlacementViolationsFor([
    { path: 'src/client/pages/PanelPage/index.tsx', text: "import css from '../../components/CardView/index.module.css'" },
    { path: 'src/client/components/CardView/index.module.css', text: '.card{color:red}' },
    { path: 'src/client/components/Metric/index.module.css', text: '.bar{color:red}' },
  ])
  assert.match(placement.join('\n'), /module must sit next to its code/)
  assert.match(placement.join('\n'), /is not imported by any module/)
})
