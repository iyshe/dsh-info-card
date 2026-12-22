/** Configuration JSON export/import helpers; built-ins are never redefined. */
import { DEFAULT_GAUGE_SIZE, isGaugeSize } from './format.ts'

function builtinPlatformIdsOf(definitions) {
  const ids = new Set()
  for (const platform of definitions?.platforms ?? []) {
    if (platform?.builtin === true && typeof platform.id === 'string') ids.add(platform.id)
  }
  return ids
}

function builtinDefIdsOf(definitions) {
  const ids = new Set()
  for (const def of definitions?.defs ?? []) {
    if (def?.locked === true && typeof def.id === 'string') ids.add(def.id)
  }
  return ids
}

function builtinColorsOf(definitions) {
  const colors = definitions?.builtinColors
  return colors !== null && typeof colors === 'object' && !Array.isArray(colors) ? colors : {}
}

function gaugeBuiltinIdsOf(definitions) {
  const ids = new Set()
  for (const def of definitions?.defs ?? []) {
    if (def?.locked === true && def?.display?.type === 'gauge' && typeof def.id === 'string') ids.add(def.id)
  }
  return ids
}

function builtinGaugeSizesOf(definitions) {
  const sizes = definitions?.builtinGaugeSizes
  if (sizes === null || typeof sizes !== 'object' || Array.isArray(sizes)) return {}
  const gaugeIds = gaugeBuiltinIdsOf(definitions)
  const result = {}
  for (const [id, size] of Object.entries(sizes)) {
    if (gaugeIds.has(id) && isGaugeSize(size)) result[id] = size
  }
  return result
}

function isBuiltinPlatform(platform, builtinIds) {
  return platform?.builtin === true || (typeof platform?.id === 'string' && builtinIds.has(platform.id))
}

function isBuiltinDef(def, builtinIds) {
  if (def?.locked === true) return true
  if (typeof def?.id !== 'string') return false
  return builtinIds.has(def.id) || /^(sys|dsh)-/.test(def.id) || def.id === 'ds-balance'
}

function withoutPresetSource(platform) {
  const { preset: _preset, ...rest } = platform
  return rest
}

/** User configuration only: built-in platforms and metadata stay code-supplied. */
export function exportConfig(definitions, state) {
  const platforms = (definitions?.platforms ?? [])
    .filter(platform => platform?.builtin !== true)
    .map(withoutPresetSource)
  const defs = (definitions?.defs ?? []).filter(def => def?.locked !== true)
  const builtinColors = builtinColorsOf(definitions)
  const builtinGaugeSizes = builtinGaugeSizesOf(definitions)
  return {
    version: 2,
    platforms,
    defs,
    ...(Object.keys(builtinColors).length === 0 ? {} : { builtinColors }),
    ...(Object.keys(builtinGaugeSizes).length === 0 ? {} : { builtinGaugeSizes }),
    layout: state?.layout,
  }
}

/**
 * Split an imported JSON document into user platforms/defs and built-in color
 * and gauge-size overrides. Old exports that still carry built-in metadata are
 * accepted: those entries are skipped instead of being sent back as user data.
 */
export function planImport(parsed, definitions) {
  const platformIds = builtinPlatformIdsOf(definitions)
  const defIds = builtinDefIdsOf(definitions)
  const gaugeIds = gaugeBuiltinIdsOf(definitions)
  const platforms = (Array.isArray(parsed?.platforms) ? parsed.platforms : [])
    .filter(platform => platform !== null && typeof platform === 'object' && !Array.isArray(platform))
    .filter(platform => !isBuiltinPlatform(platform, platformIds))
    .map(withoutPresetSource)
  const defs = []
  const colors = new Map()
  const sizes = new Map()
  for (const [id, colorScript] of Object.entries(builtinColorsOf(parsed))) {
    if (typeof colorScript === 'string' && colorScript.trim() !== '' && defIds.has(id)) {
      colors.set(id, colorScript)
    }
  }
  const importedSizes = parsed?.builtinGaugeSizes
  if (importedSizes !== null && typeof importedSizes === 'object' && !Array.isArray(importedSizes)) {
    for (const [id, size] of Object.entries(importedSizes)) {
      if (gaugeIds.has(id) && isGaugeSize(size)) sizes.set(id, size)
    }
  }
  for (const def of Array.isArray(parsed?.defs) ? parsed.defs : []) {
    if (def === null || typeof def !== 'object' || Array.isArray(def)) continue
    if (isBuiltinDef(def, defIds)) {
      if (typeof def.colorScript === 'string' && def.colorScript.trim() !== '' && defIds.has(def.id)) {
        colors.set(def.id, def.colorScript)
      }
      if (gaugeIds.has(def.id) && isGaugeSize(def.display?.size) && def.display.size !== DEFAULT_GAUGE_SIZE) {
        sizes.set(def.id, def.display.size)
      }
      continue
    }
    defs.push(def)
  }
  return {
    platforms,
    defs,
    builtinColors: [...colors.entries()].map(([id, colorScript]) => ({ id, colorScript })),
    builtinGaugeSizes: [...sizes.entries()].map(([id, size]) => ({ id, size })),
  }
}

/** Apply one imported configuration through the existing channel endpoints. */
export async function applyImport(store, parsed, { definitions, state }) {
  const plan = planImport(parsed, definitions)
  for (const platform of plan.platforms) {
    try {
      await store.call('platform/define', { platform })
    } catch (error) {
      if (error?.code === 'duplicate-id') await store.call('platform/update', { id: platform.id, platform })
      else throw error
    }
  }
  for (const def of plan.defs) {
    try {
      await store.call('define', { def })
    } catch (error) {
      if (error?.code === 'duplicate-id') await store.call('update', { id: def.id, def })
      else throw error
    }
  }
  for (const { id, colorScript } of plan.builtinColors) {
    await store.call('update', { id, def: { id, colorScript } })
  }
  for (const { id, size } of plan.builtinGaugeSizes) {
    await store.call('update', { id, def: { id, display: { size } } })
  }
  if (parsed.layout !== undefined) {
    await store.call('layout/save', { revision: state.revision, layout: parsed.layout })
    await store.loadLayout()
  }
  await store.loadDefinitions()
  await store.loadSnapshot('snapshot')
}

/**
 * Return the value/color functions in an import plan that would select the
 * Node runtime. The host analyzer is authoritative; no browser-side guess is
 * made from source substrings.
 */
export async function nodeScriptsInImport(store, parsed, definitions) {
  const plan = planImport(parsed, definitions)
  const candidates = []
  for (const def of plan.defs) {
    if (typeof def.script === 'string' && def.script.trim() !== '') {
      candidates.push({ id: def.id, field: 'script', kind: 'value', source: def.script })
    }
    if (typeof def.colorScript === 'string' && def.colorScript.trim() !== '') {
      candidates.push({ id: def.id, field: 'colorScript', kind: 'color', source: def.colorScript })
    }
  }
  for (const { id, colorScript } of plan.builtinColors) {
    candidates.push({ id, field: 'colorScript', kind: 'color', source: colorScript })
  }
  const found = []
  for (const candidate of candidates) {
    const result = await store.call('script/analyze', { source: candidate.source, kind: candidate.kind })
    if (result?.runtime === 'node') found.push({ id: candidate.id, field: candidate.field, kind: candidate.kind })
  }
  return found
}

/**
 * Run an import only after the caller confirms any Node functions. The
 * confirmation happens before the first write, so cancelling leaves every
 * definition, layout and override untouched.
 */
export async function importConfigWithConfirmation(store, parsed, { definitions, state, confirm }) {
  const nodeScripts = await nodeScriptsInImport(store, parsed, definitions)
  if (nodeScripts.length > 0) {
    const accepted = await confirm(nodeScripts)
    if (accepted !== true) return { applied: false, nodeScripts }
  }
  await applyImport(store, parsed, { definitions, state })
  return { applied: true, nodeScripts }
}
