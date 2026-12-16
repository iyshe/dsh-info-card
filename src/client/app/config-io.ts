/** Configuration JSON export/import helpers; built-ins are never redefined. */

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

function isBuiltinPlatform(platform, builtinIds) {
  return platform?.builtin === true || (typeof platform?.id === 'string' && builtinIds.has(platform.id))
}

function isBuiltinDef(def, builtinIds) {
  if (def?.locked === true) return true
  if (typeof def?.id !== 'string') return false
  return builtinIds.has(def.id) || /^(sys|dsh)-/.test(def.id) || def.id === 'ds-balance'
}

/** User configuration only: built-in platforms and metadata stay code-supplied. */
export function exportConfig(definitions, state) {
  const platforms = (definitions?.platforms ?? []).filter(platform => platform?.builtin !== true)
  const defs = (definitions?.defs ?? []).filter(def => def?.locked !== true)
  const builtinColors = builtinColorsOf(definitions)
  return {
    version: 2,
    platforms,
    defs,
    ...(Object.keys(builtinColors).length === 0 ? {} : { builtinColors }),
    layout: state?.layout,
  }
}

/**
 * Split an imported JSON document into user platforms/defs and built-in color
 * overrides. Old exports that still carry built-in platforms or metadata are
 * accepted: those entries are skipped instead of being sent back as user data.
 */
export function planImport(parsed, definitions) {
  const platformIds = builtinPlatformIdsOf(definitions)
  const defIds = builtinDefIdsOf(definitions)
  const platforms = (Array.isArray(parsed?.platforms) ? parsed.platforms : [])
    .filter(platform => platform !== null && typeof platform === 'object' && !Array.isArray(platform))
    .filter(platform => !isBuiltinPlatform(platform, platformIds))
  const defs = []
  const colors = new Map()
  for (const [id, colorScript] of Object.entries(builtinColorsOf(parsed))) {
    if (typeof colorScript === 'string' && colorScript.trim() !== '' && defIds.has(id)) {
      colors.set(id, colorScript)
    }
  }
  for (const def of Array.isArray(parsed?.defs) ? parsed.defs : []) {
    if (def === null || typeof def !== 'object' || Array.isArray(def)) continue
    if (isBuiltinDef(def, defIds)) {
      if (typeof def.colorScript === 'string' && def.colorScript.trim() !== '' && defIds.has(def.id)) {
        colors.set(def.id, def.colorScript)
      }
      continue
    }
    defs.push(def)
  }
  return {
    platforms,
    defs,
    builtinColors: [...colors.entries()].map(([id, colorScript]) => ({ id, colorScript })),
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
  if (parsed.layout !== undefined) {
    await store.call('layout/save', { revision: state.revision, layout: parsed.layout })
    await store.loadLayout()
  }
  await store.loadDefinitions()
  await store.loadSnapshot('snapshot')
}
