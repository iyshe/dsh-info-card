import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const IMPORT_PATTERN = /^import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm
const PURE = new Set([
  'src/client/app/constants.ts',
  'src/client/app/i18n.ts',
  'src/client/app/format.ts',
  'src/client/app/placement-presets.ts',
  'src/client/app/styles.ts',
  'src/client/components/style.ts',
  'src/client/ui/preview.ts',
])
const ADAPTERS = new Set(['deepseek', 'system', 'custom', 'volcengine', 'qianfan'])
const stem = file => file.split('/').pop().replace(/\.[^.]+$/, '')
const pageOf = file => file.startsWith('src/client/pages/') ? file.split('/')[3] : undefined

function relativePath(absolute) {
  return absolute.slice(root.length + 1).split(sep).join('/')
}

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, found)
    else if (/\.(js|ts|tsx|css)$/.test(entry.name)) found.push(path)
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
    { path: 'src/host/presets/deepseek.ts', text: "import { system } from './system.ts'" },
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
