/** Startup installer: materialize bundled preset platforms once per installation. */
import { validateDef, validatePlatform, validatePlatformScripts, validateScripts } from './core/validate.ts'
import { materializeDefsFromTemplate, platformFromTemplate, presetTemplates } from './templates/index.ts'
import { BUILTIN_PLATFORMS, createPresets, presetCatalog } from './presets/index.ts'
import { createPlatformRuntime } from './presets/runtime.ts'

const PRESET_LOCALE = 'zh'

function defaultReport(presetId, error) {
  try {
    console.warn(`[dsh-info-card] preset platform "${presetId}" was not installed:`, error?.message ?? error)
  } catch {
    // Logging must never stop another preset or plugin startup.
  }
}

/**
 * Check every bundled preset against this install's ledger. A recorded preset
 * is never touched again. An unrecorded one is either recorded as `existing`
 * (a platform with its id, or metadata still pointing at that id, is already
 * there) or materialized from its template and recorded atomically with the
 * platform and metadata definitions.
 *
 * One bad preset never blocks another preset, and a failure writes nothing so
 * the next startup retries it.
 *
 * @param {import('./stores/metrics-store.ts').MetricsStore} store
 * @param {{ templates?: Array<Record<string, any>>, onError?: (presetId: string, error: any) => void }} [options]
 * @returns {Promise<Array<{ presetId: string, outcome: 'seeded'|'existing' }>>}
 */
export async function installPresetPlatforms(store: any, options: { templates?: Array<Record<string, any>>, onError?: (presetId: string, error: any) => void } = {}) {
  const installed = []
  const report = typeof options.onError === 'function' ? options.onError : defaultReport
  const templates = options.templates ?? presetTemplates()
  const builtinIds = BUILTIN_PLATFORMS.map(platform => platform.id)

  for (const template of templates) {
    const presetId = template.id
    if (typeof presetId !== 'string' || presetId === '') continue
    const current = store.load()
    if (Object.prototype.hasOwnProperty.call(current.appliedPresets ?? {}, presetId)) continue
    const targetId = template.platform?.id
    if (typeof targetId !== 'string' || targetId === '') continue

    const existing = current.platforms.some(platform => platform?.id === targetId)
      || current.defs.some(def => def?.platform === targetId)
    if (existing) {
      try {
        store.applyPresetInstall(presetId, { outcome: 'existing' })
        installed.push({ presetId, outcome: 'existing' })
      } catch (error) {
        report(presetId, error)
      }
      continue
    }

    try {
      const base = platformFromTemplate(template, PRESET_LOCALE)
      if (base === undefined) continue
      const platform = { ...base, preset: presetId }
      const usedIds = new Set(current.defs.map(def => def?.id).filter(id => typeof id === 'string'))
      const defs = materializeDefsFromTemplate(template, targetId, PRESET_LOCALE, usedIds)
      const checkedPlatform: any = validatePlatform(platform, {
        existing: current.platforms,
        builtin: builtinIds,
        allowHttp: store.settings.allowHttp,
        platforms: [],
      })
      if (!checkedPlatform.ok) {
        report(presetId, checkedPlatform.error)
        continue
      }
      const platformScripts: any = await validatePlatformScripts(checkedPlatform.platform)
      if (!platformScripts.ok) {
        report(presetId, platformScripts.error)
        continue
      }
      const runtime = createPlatformRuntime({
        id: String(checkedPlatform.platform.id),
        label: typeof checkedPlatform.platform.label === 'string' ? checkedPlatform.platform.label : String(checkedPlatform.platform.id),
        builtin: false,
        preset: presetId,
        params: Array.isArray(checkedPlatform.platform.params) ? checkedPlatform.platform.params : [],
      })
      const platformsForDefs = presetCatalog([...createPresets(current.platforms), runtime], PRESET_LOCALE)
      const existingDefs = [...current.defs]
      let valid = true
      for (const def of defs) {
        const checkedDef: any = validateDef(def, {
          platforms: platformsForDefs,
          existing: existingDefs,
          isCreate: true,
          allowHttp: store.settings.allowHttp,
        })
        if (!checkedDef.ok) {
          report(presetId, checkedDef.error)
          valid = false
          break
        }
        const scripts: any = await validateScripts(checkedDef.def)
        if (!scripts.ok) {
          report(presetId, scripts.error)
          valid = false
          break
        }
        existingDefs.push(checkedDef.def)
      }
      if (!valid) continue
      const storedPlatform = { ...checkedPlatform.platform, preset: presetId }
      store.applyPresetInstall(presetId, { outcome: 'seeded', platform: storedPlatform, defs })
      installed.push({ presetId, outcome: 'seeded' })
    } catch (error) {
      // Validation, template materialization or the atomic store write failed:
      // nothing is recorded, so this preset is retried on the next startup.
      report(presetId, error)
    }
  }
  return installed
}
