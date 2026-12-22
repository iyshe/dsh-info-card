/**
 * Loaded by the Node child process from the user's Node script directory. Its
 * location gives dynamic import() and createRequire() the intended base URL.
 */
export const NODE_LOADER_FILENAME = '.dsh-info-card-runtime.mjs'

export const NODE_LOADER_SOURCE = `import { createRequire as __dshCreateRequire } from 'node:module'
const __dshRequire = __dshCreateRequire(import.meta.url)
export const requireFromModuleDir = __dshRequire
export const importFromModuleDir = (specifier) => import(specifier)
export function compileUserFunction(source) {
  return new Function('require', 'return (' + source + '\\n);')(__dshRequire)
}
`
