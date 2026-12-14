/**
 * Guards the React 19 adapter import: without it Arco's imperative renderer
 * (Modal.confirm, Message, Notification) falls back to the removed
 * ReactDOM.render and the discard-confirmation dialogs throw.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/client/ui/arco.tsx', import.meta.url), 'utf8')
const artifact = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

test('the Arco barrel imports the React 19 adapter', () => {
  assert.match(source, /import '@arco-design\/web-react\/es\/_util\/react-19-adapter'/)
})

test('the generated client asks the host module table for react-dom/client', () => {
  assert.match(artifact, /require\("react-dom\/client"\)/)
})