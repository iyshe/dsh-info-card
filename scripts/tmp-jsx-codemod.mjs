import { readFile, writeFile, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import traverseModule from '@babel/traverse'
import generateModule from '@babel/generator'
import * as t from '@babel/types'

const traverse = traverseModule.default ?? traverseModule
const generate = generateModule.default ?? generateModule
const root = dirname(dirname(fileURLToPath(import.meta.url)))

const FILES = [
  'cards/CardPopover.js',
  'cards/CardView.js',
  'cards/DockEntry.js',
  'cards/InfoPanel.js',
  'cards/Metric.js',
  'cards/SlotStrip.js',
  'cards/Stack.js',
  'CredentialField.js',
  'main.js',
  'pages/BuilderSection.js',
  'pages/CardsPage.js',
  'pages/MetricsPage.js',
  'pages/PanelPage.js',
  'pages/SettingsPage.js',
  'ui/Boundary.js',
  'ui/controls.js',
]

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

function tagOf(node) {
  if (node.type === 'StringLiteral') return { name: t.jsxIdentifier(node.value), html: node.value }
  if (node.type === 'Identifier') return { name: t.jsxIdentifier(node.name), html: undefined }
  if (node.type === 'MemberExpression' && !node.computed) {
    if (node.object.type === 'Identifier' && node.property.type === 'Identifier') {
      return { name: t.jsxMemberExpression(t.jsxIdentifier(node.object.name), t.jsxIdentifier(node.property.name)), html: undefined }
    }
    if (node.object.type === 'MemberExpression') {
      const object = tagOf(node.object)
      if (object.name.type === 'JSXMemberExpression' || object.name.type === 'JSXIdentifier') {
        return { name: t.jsxMemberExpression(object.name, t.jsxIdentifier(node.property.name)), html: undefined }
      }
    }
  }
  throw new Error(`unsupported tag: ${node.type}`)
}

function isFragment(node) {
  return node.type === 'MemberExpression'
    && node.object.type === 'Identifier'
    && node.object.name === 'React'
    && node.property.type === 'Identifier'
    && node.property.name === 'Fragment'
}

function attributeName(key) {
  if (key.type === 'Identifier') return t.jsxIdentifier(key.name)
  if (key.type === 'StringLiteral') return t.jsxIdentifier(key.value)
  throw new Error(`unsupported attribute key: ${key.type}`)
}

function attributesOf(node) {
  if (node === undefined || node === null) return []
  if (node.type === 'NullLiteral') return []
  if (node.type !== 'ObjectExpression') return [t.jsxSpreadAttribute(node)]
  return node.properties.map(property => {
    if (property.type === 'SpreadElement') return t.jsxSpreadAttribute(property.argument)
    if (property.type !== 'ObjectProperty' && property.type !== 'Property') throw new Error(`unsupported prop: ${property.type}`)
    const name = attributeName(property.key)
    const value = property.value
    if (value.type === 'StringLiteral') return t.jsxAttribute(name, t.stringLiteral(value.value))
    if (value.type === 'BooleanLiteral') {
      if (value.value === true) return t.jsxAttribute(name, null)
      return t.jsxAttribute(name, t.jsxExpressionContainer(t.booleanLiteral(false)))
    }
    return t.jsxAttribute(name, t.jsxExpressionContainer(value))
  })
}

function childOf(node) {
  if (node.type === 'StringLiteral') {
    if (node.value === '') return undefined
    if (/[<{}]/.test(node.value)) return t.jsxExpressionContainer(t.stringLiteral(node.value))
    return t.jsxText(node.value)
  }
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') return node
  if (node.type === 'NullLiteral') return t.jsxExpressionContainer(t.nullLiteral())
  if (node.type === 'SpreadElement') return t.jsxExpressionContainer(node.argument)
  return t.jsxExpressionContainer(node)
}

function jsxOf(call, state) {
  const args = call.arguments
  const fragment = isFragment(args[0])
  const children = args.slice(2).map(childOf).filter(Boolean)

  if (fragment) {
    const propAttrs = attributesOf(args[1])
    if (propAttrs.length === 0) {
      return t.jsxFragment(t.jsxOpeningFragment(), t.jsxClosingFragment(), children)
    }
    const name = t.jsxMemberExpression(t.jsxIdentifier('React'), t.jsxIdentifier('Fragment'))
    const selfClosing = children.length === 0
    return t.jsxElement(
      t.jsxOpeningElement(name, propAttrs, selfClosing),
      selfClosing ? null : t.jsxClosingElement(name),
      selfClosing ? [] : children,
      selfClosing,
    )
  }

  const { name, html } = tagOf(args[0])
  const attrs = attributesOf(args[1])
  const selfClosing = children.length === 0 && (html === undefined || VOID.has(html))
  return t.jsxElement(
    t.jsxOpeningElement(name, attrs, selfClosing),
    selfClosing ? null : t.jsxClosingElement(name),
    selfClosing ? [] : children,
    selfClosing,
  )
}

for (const relative of FILES) {
  const file = join(root, 'src', 'client', relative)
  const source = await readFile(file, 'utf8')
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  let converted = 0
  traverse(ast, {
    CallExpression: {
      exit(path) {
        const callee = path.node.callee
        if (callee.type !== 'Identifier' || callee.name !== 'h') return
        path.replaceWith(jsxOf(path.node))
        converted += 1
        path.skip()
      },
    },
  })
  let output = generate(ast, { comments: true, jsescOption: { minimal: true } }, source).code
  if (converted > 0) output = output.replace(/\nconst h = React\.createElement\n/, '\n')
  const target = file.replace(/\.js$/, '.tsx')
  await writeFile(target, output + '\n', 'utf8')
  if (target !== file) await rename(file, file + '.bak')
  console.log(`${relative}: ${converted} h() -> JSX, wrote ${relative.replace(/\.js$/, '.tsx')}`)
}