import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { transformSync } from 'esbuild'

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export default ""', shortCircuit: true }
    }
    if (url.endsWith('.ts') || url.endsWith('.tsx')) {
      const source = readFileSync(new URL(url), 'utf8')
      const result = transformSync(source, {
        loader: url.endsWith('.tsx') ? 'tsx' : 'ts',
        format: 'esm',
        target: 'node22',
        jsx: 'automatic',
        sourcemap: false,
      })
      return { format: 'module', source: result.code, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

const { applyArcoTokens, arcoPortalHost, registerArcoScope, resolveRgbTriple } = await import('../src/client/app/arco-theme.ts')

function withDom(color, run) {
  const previous = {
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
    MutationObserver: globalThis.MutationObserver,
  }
  const created = []
  globalThis.document = {
    documentElement: {},
    body: { appendChild(node) { created.push(node) } },
    createElement() {
      return { style: {}, className: '', setAttribute() {}, remove() {}, appendChild() {} }
    },
    querySelector() { return null },
    head: { appendChild() {} },
  }
  globalThis.getComputedStyle = () => ({
    color,
    getPropertyValue: () => '#4d6bfe',
  })
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  }
  try {
    return run(created)
  } finally {
    globalThis.document = previous.document
    globalThis.getComputedStyle = previous.getComputedStyle
    globalThis.MutationObserver = previous.MutationObserver
  }
}

test('RGB triples are resolved from the host palette', () => {
  withDom('rgb(77, 107, 254)', () => {
    assert.equal(resolveRgbTriple('#4d6bfe'), '77,107,254')
  })
})

test('an unreadable colour leaves the Arco default in place', () => {
  withDom('color(srgb 0.3 0.4 0.5)', () => {
    assert.equal(resolveRgbTriple('color(srgb 0.3 0.4 0.5)'), undefined)
    assert.equal(resolveRgbTriple(''), undefined)
  })
})

test('host tokens are pushed onto the scope element', () => {
  const applied = new Map()
  withDom('rgb(10, 20, 30)', () => {
    const target = {
      style: {
        setProperty(name, value) { applied.set(name, value) },
        removeProperty(name) { applied.delete(name) },
      },
    }
    applyArcoTokens(target)
    assert.equal(applied.get('--primary-6'), '10,20,30')
    assert.equal(applied.get('--danger-6'), '10,20,30')
    assert.equal(applied.get('--success-6'), '10,20,30')
    assert.equal(applied.get('--primary-3'), '10,20,30', 'focus rings follow the host brand when no focus token exists')
    assert.equal(applied.get('--primary-1'), '10,20,30', 'derived palette steps are resolved')
    assert.equal(applied.get('--danger-1'), '10,20,30')
  })
})

test('a registered page scope receives the same palette and can be released', () => {
  const applied = new Map()
  withDom('rgb(10, 20, 30)', () => {
    const scope = {
      style: {
        setProperty(name, value) { applied.set(name, value) },
        removeProperty(name) { applied.delete(name) },
      },
    }
    const cleanup = registerArcoScope(scope)
    assert.equal(applied.get('--primary-6'), '10,20,30')
    cleanup()
  })
})

test('the popup host is created once and carries the scope class', () => {
  withDom('rgb(1, 2, 3)', created => {
    const first = arcoPortalHost()
    const second = arcoPortalHost()
    assert.equal(first, second)
    assert.match(first.className, /dsh-ip-arco/)
    assert.equal(created.length, 1)
  })
})

test('primary button ink follows the inverse host surface instead of fixed white', () => {
  const css = readFileSync(new URL('../src/client/app/arco-theme.css', import.meta.url), 'utf8')
  const rule = /\.dsh-ip-arco \.arco-btn-primary:not\(\.arco-btn-disabled\)[^{]*\{([^}]*)\}/s.exec(css)
  assert.ok(rule, 'the primary button ink rule exists')
  assert.match(rule[0], /color:var\(--dsw-alias-bg-base\)/)
  assert.match(css, /\.arco-btn-primary:not\(\.arco-btn-disabled\):hover/)
  assert.match(css, /\.arco-btn-primary:not\(\.arco-btn-disabled\):active/)
  assert.match(css, /\.arco-btn-primary:not\(\.arco-btn-disabled\):focus-visible/)
  assert.equal(/\.arco-btn-primary[^{]*\{[^}]*color:\s*#fff/i.test(css), false, 'no fixed white label')
})

test('alert background tints derive from host tokens in both themes', () => {
  const css = readFileSync(new URL('../src/client/app/arco-theme.css', import.meta.url), 'utf8')
  for (const [name, token] of [
    ['--color-primary-light-1', '--dsw-alias-brand-primary'],
    ['--color-danger-light-1', '--dsw-alias-state-error-primary'],
    ['--color-success-light-1', '--dsw-alias-state-success-primary'],
    ['--color-warning-light-1', '--dsw-alias-state-warn-primary'],
  ]) {
    const pattern = new RegExp(`${name}:\\s*color-mix\\(in srgb, var\\(${token}\\) \\d+%, var\\(--dsw-alias-bg-base\\)\\)`)
    assert.match(css, pattern, `${name} follows ${token}`)
  }
  assert.match(css, /--color-link-light-1:\s*color-mix\(in srgb, var\(--dsw-alias-brand-primary\)/)
})
