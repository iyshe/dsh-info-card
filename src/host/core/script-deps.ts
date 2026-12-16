/** Static and runtime-observed platform parameter references in user scripts. */
import { parse } from '@babel/parser'
import { observedDependencyMap } from './script-context.ts'

function propertyName(node) {
  if (node === null || node === undefined) return undefined
  if (node.type === 'Identifier') return node.name
  if (node.type === 'StringLiteral') return node.value
  if (node.type === 'NumericLiteral') return String(node.value)
  return undefined
}

function memberPath(node): string[] | undefined {
  if (node === null || node === undefined) return undefined
  if (node.type === 'Identifier') return [node.name]
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    let name
    if (node.computed) {
      if (node.property.type === 'StringLiteral') name = node.property.value
      else if (node.property.type === 'NumericLiteral') name = String(node.property.value)
    } else {
      name = propertyName(node.property)
    }
    if (typeof name !== 'string') return undefined
    const base = memberPath(node.object)
    return base === undefined ? undefined : [...base, name]
  }
  return undefined
}

function walk(node, visit) {
  if (node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const entry of node) walk(entry, visit)
    return
  }
  if (typeof node.type === 'string') visit(node)
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue
    if (value !== null && typeof value === 'object') walk(value, visit)
  }
}

/**
 * Scan literal `ctx.params.x` and `ctx.platforms.id.params.x` references.
 * Dynamic/computed keys are deliberately not guessed.
 * @param {unknown} source
 * @returns {{ own: string[], platforms: Map<string, string[]> }}
 */
export function scanScriptRefs(source) {
  const own = new Set<string>()
  const platforms = new Map<string, Set<string>>()
  if (typeof source !== 'string' || source.trim() === '') return { own: [], platforms }
  let ast
  try {
    ast = parse(`(${source})`, { sourceType: 'script', plugins: [] })
  } catch {
    return { own: [], platforms }
  }
  walk(ast, node => {
    if (node.type !== 'MemberExpression' && node.type !== 'OptionalMemberExpression') return
    const path = memberPath(node)
    if (path === undefined || path[0] !== 'ctx') return
    if (path[1] === 'params' && path.length === 3) {
      own.add(path[2])
      return
    }
    if (path[1] === 'platforms' && path.length === 5 && path[3] === 'params') {
      let keys = platforms.get(path[2])
      if (keys === undefined) {
        keys = new Set()
        platforms.set(path[2], keys)
      }
      keys.add(path[4])
    }
  })
  return {
    own: [...own],
    platforms: new Map([...platforms.entries()].map(([platform, keys]) => [platform, [...keys]])),
  }
}

function addRef(map, key) {
  let entry = map.get(key)
  if (entry === undefined) {
    entry = { defs: new Set(), params: new Set() }
    map.set(key, entry)
  }
  return entry
}

/**
 * Combine literal script references with runtime observations into counts
 * suitable for delete confirmations.
 * @param {{ defs: any[], platforms: any[] }} input
 */
export function collectScriptDependencies({ defs, platforms }, observed = observedDependencyMap()) {
  const paramRefs = new Map<string, { defs: Set<string>, params: Set<string> }>()
  const platformRefs = new Map<string, { defs: Set<string>, params: Set<string> }>()
  const add = (ownerKind, ownerId, targetPlatform, key) => {
    const paramKey = `${targetPlatform}:${key}`
    const param = addRef(paramRefs, paramKey)
    const platform = addRef(platformRefs, targetPlatform)
    if (ownerKind === 'def') {
      param.defs.add(ownerId)
      platform.defs.add(ownerId)
    } else {
      param.params.add(ownerId)
      platform.params.add(ownerId)
    }
  }
  const scan = (owner, ownerPlatformId, ownerKind, ownerId, sources) => {
    const refs = new Set<string>()
    for (const source of sources) {
      const found = scanScriptRefs(source)
      for (const key of found.own) refs.add(`${ownerPlatformId}:${key}`)
      for (const [platform, keys] of found.platforms) {
        for (const key of keys) refs.add(`${platform}:${key}`)
      }
    }
    const runtime = observed.get(owner)
    if (runtime !== undefined) {
      for (const [platform, keys] of runtime) {
        for (const key of keys) refs.add(`${platform}:${key}`)
      }
    }
    for (const ref of refs) {
      const separator = ref.indexOf(':')
      if (separator <= 0) continue
      add(ownerKind, ownerId, ref.slice(0, separator), ref.slice(separator + 1))
    }
  }
  for (const def of defs ?? []) {
    scan(`def:${def.id}`, def.platform, 'def', def.id, [def.script, def.colorScript].filter(source => typeof source === 'string'))
  }
  for (const platform of platforms ?? []) {
    for (const param of platform?.params ?? []) {
      if (param?.type !== 'script') continue
      scan(`param:${platform.id}:${param.key}`, platform.id, 'param', `${platform.id}:${param.key}`, [param.script])
    }
  }
  return { paramRefs, platformRefs }
}
