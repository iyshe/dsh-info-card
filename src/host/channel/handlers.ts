/** Private panel channel handlers: definitions, platforms, layout, settings, snapshot, test. */
import { join } from 'node:path'
import { mergedDefs } from '../catalog.ts'
import { DEFAULT_GAUGE_SIZE, isGaugeSize } from '../core/display.ts'
import { validateDef, validateLayout, validatePlatform, validatePlatformScripts, validateScripts } from '../core/validate.ts'
import { isRecord } from '../core/path.ts'
import { isCredentialRef } from '../core/credential.ts'
import { createParamResolver } from '../core/resolver.ts'
import { scriptApiCatalog } from '../core/script-api.ts'
import { collectScriptDependencies } from '../core/script-deps.ts'
import { forgetObservedDependencies } from '../core/script-context.ts'
import { formatScriptSource } from '../core/script-format.ts'
import { scriptRuntimeOf } from '../core/script-mode.ts'
import { createPlatformRuntime } from '../presets/runtime.ts'
import { functionCatalog, presetCatalog, signerCatalog } from '../presets/index.ts'
import { getTemplate, materializeTemplateDefs, prepareTemplatePlatform, templateCatalog } from '../templates/index.ts'

function ok(value) {
  return { ok: true, value }
}

function failure(code, field, message) {
  return { ok: false, error: { code, message, details: { field } } }
}

function validationFailure(error) {
  return failure(error.code, error.field, error.message)
}

function normalizeDef(def) {
  const stored = {
    ...def,
    label: typeof def.label === 'string' ? def.label.trim() : def.label,
  }
  return stored
}

/** Preset provenance is server-managed; submitted platform payloads never set it. */
function withoutPreset(platform) {
  const { preset: _preset, ...rest } = platform
  return rest
}

/**
 * Relabel built-in metrics for the locale of this request. Cached results carry
 * the label of the locale they were fetched under; the catalog is the source of
 * truth for those ids.
 */
function localize(result, defs) {
  const labels = new Map(defs.filter(def => def.locked === true).map(def => [def.id, def.label]))
  if (labels.size === 0) return result
  return {
    ...result,
    metrics: result.metrics.map(metric => {
      const label = labels.get(metric.id)
      return label === undefined || metric.label === label ? metric : { ...metric, label }
    }),
  }
}

function probeValue(metric) {
  if (metric === undefined) return []
  const display = metric.display?.type ?? 'text'
  return [{
    label: metric.label ?? '',
    display,
    ...(display === 'gauge' ? { size: metric.display?.size ?? DEFAULT_GAUGE_SIZE } : {}),
    value: metric.value ?? null,
    color: metric.color ?? null,
  }]
}

export function createHandlers({ store, layout, scheduler, presets, buildEnv, dataDir, credentials }: {
  store: any
  layout: any
  scheduler: any
  presets: any[] | (() => any[])
  buildEnv: (locale: string) => Record<string, any>
  dataDir: { path: string, source: string, reasons: string[] }
  credentials?: () => any
}) {
  const presetList = () => typeof presets === 'function' ? presets() : presets
  const builtinIds = () => presetList().filter(preset => preset.builtin === true).map(preset => preset.id)
  const credentialService = () => credentials?.()

  return async function handle(endpoint, payload, signal) {
    try {
      const locale = isRecord(payload) && typeof payload.locale === 'string' ? payload.locale : 'en'
      const env = buildEnv(locale)
      env.nodeModuleDir = join(dataDir.path, 'node')
      const current = presetList()
      const byId = new Map(current.map(preset => [preset.id, preset]))
      env.runtimesById = byId
      const catalog = presetCatalog(current, locale)
          const functions = functionCatalog(locale)
          const signers = signerCatalog(locale)
          const defs = mergedDefs(store, locale)

      const checkDef = (def, { isCreate }): any => {
        return validateDef(def, {
          platforms: catalog,
          existing: store.defs,
          isCreate,
          allowHttp: store.settings.allowHttp,
        })
      }

      const validateBuiltinPatch = async (builtin, def) => {
        const gauge = builtin?.display?.type === 'gauge'
        const extra = Object.keys(def).filter(key => key !== 'id' && key !== 'colorScript' && !(gauge && key === 'display'))
        if (extra.length > 0) {
          return failure('builtin-readonly', extra[0], 'built-in metadata only allows editing the color function and gauge size')
        }
        let colorScript
        if (def.colorScript !== undefined) {
          if (typeof def.colorScript !== 'string') {
            return failure('invalid-script', 'colorScript', 'a color script must be text')
          }
          colorScript = def.colorScript.trim()
          if (colorScript !== '') {
            const scripts: any = await validateScripts({ colorScript })
            if (!scripts.ok) return validationFailure(scripts.error)
          }
        }
        let gaugeSize
        if (gauge && def.display !== undefined) {
          if (!isRecord(def.display)) return failure('invalid-display', 'display', 'display must be an object')
          const extraDisplay = Object.keys(def.display).filter(key => key !== 'size')
          if (extraDisplay.length > 0) {
            return failure('builtin-readonly', `display.${extraDisplay[0]}`, 'built-in metadata only allows editing the gauge size')
          }
          if (!isGaugeSize(def.display.size)) {
            return failure('invalid-display', 'display.size', 'display.size must be mini, small, default or large')
          }
          gaugeSize = def.display.size
        }
        return {
          ...(colorScript === undefined ? {} : { colorScript }),
          ...(gaugeSize === undefined ? {} : { gaugeSize }),
        }
      }

      switch (endpoint) {
        case 'ping':
          return ok({ ok: true, ts: Date.now() })

        case 'snapshot': {
          const result = localize(scheduler.snapshot(defs, byId), defs)
          return ok({ ...result, nextDueAt: scheduler.nextDueAt(defs, byId), revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'refresh': {
          const force = isRecord(payload) && payload.force === true
          const rawMetrics = isRecord(payload) ? payload.metrics : undefined
          if (rawMetrics !== undefined
            && (!Array.isArray(rawMetrics) || rawMetrics.some(id => typeof id !== 'string' || id.length === 0 || id.length > 64))) {
            return failure('bad-request', 'metrics', 'metrics must be an array of metadata ids')
          }
          const requested = Array.isArray(rawMetrics) ? [...new Set(rawMetrics)].slice(0, 64) : []
          const result = requested.length === 0
            ? await scheduler.refresh(defs, byId, env, { force, signal })
            : await scheduler.refresh(defs, byId, env, { force, signal, only: new Set(requested) })
          const localized = localize(result, defs)
          return ok({ ...localized, nextDueAt: scheduler.nextDueAt(defs, byId), revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'definitions': {
          const dependencyIndex = collectScriptDependencies({ defs, platforms: store.platforms })
          const dependencies = {
            params: Object.fromEntries([...dependencyIndex.paramRefs].map(([key, value]) => [key, {
              defs: [...value.defs],
              params: [...value.params],
            }])),
            platforms: Object.fromEntries([...dependencyIndex.platformRefs].map(([key, value]) => [key, {
              defs: [...value.defs],
              params: [...value.params],
            }])),
          }
          const platforms = await Promise.all(catalog.map(async entry => {
            const runtime = byId.get(entry.id)
            const status = runtime?.statusHook !== undefined ? await runtime.statusHook(env) : 'ready'
            return { ...entry, status }
          }))
          const scriptRuntimes = Object.fromEntries(defs.map(def => [def.id, {
            ...(typeof def.script === 'string' ? { script: scriptRuntimeOf(def.script, 'value') } : {}),
            ...(typeof def.colorScript === 'string' ? { colorScript: scriptRuntimeOf(def.colorScript, 'color') } : {}),
          }]))
          return ok({
            platforms,
            functions,
            signers,
            scriptApi: scriptApiCatalog(locale),
            dependencies,
            templates: templateCatalog(locale),
            defs,
            settings: store.settings,
            builtinColors: store.builtinColors ?? {},
            builtinGaugeSizes: store.builtinGaugeSizes ?? {},
            secretRefs: store.load().secretRefs,
            dataDir,
            nodeModuleDir: env.nodeModuleDir,
            scriptRuntimes,
            corrupt: { metrics: store.corruptPath ?? null, layout: layout.corruptPath ?? null },
          })
        }

        case 'define': {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure('bad-request', 'def', 'def is required')
          const checked = checkDef(payload.def, { isCreate: true })
          if (!checked.ok) return validationFailure(checked.error)
          const scripts: any = await validateScripts(checked.def)
          if (!scripts.ok) return validationFailure(scripts.error)
          const stored = normalizeDef(checked.def)
          forgetObservedDependencies(`def:${stored.id}`)
          store.define(stored)
          return ok({ def: stored })
        }

        case 'update': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          const def = payload.def
          if (!isRecord(def)) return failure('bad-request', 'def', 'def is required')
          if (def.id !== payload.id) return failure('id-mismatch', 'id', 'definition id must match the target id')
          const builtin = defs.find(entry => entry.id === payload.id && entry.locked === true)
          if (builtin !== undefined) {
            const checkedBuiltin: any = await validateBuiltinPatch(builtin, def)
            if (checkedBuiltin.ok === false) return checkedBuiltin
            if (Object.prototype.hasOwnProperty.call(checkedBuiltin, 'colorScript')) {
              store.setBuiltinColor(payload.id, checkedBuiltin.colorScript)
            }
            if (checkedBuiltin.gaugeSize !== undefined) {
              store.setBuiltinGaugeSize(payload.id, checkedBuiltin.gaugeSize)
            }
            forgetObservedDependencies(`def:${payload.id}`)
            const updated = mergedDefs(store, locale).find(entry => entry.id === payload.id)
            return ok({ def: updated })
          }
          if (!store.defs.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'definition does not exist')
          const checked = checkDef(def, { isCreate: false })
          if (!checked.ok) return validationFailure(checked.error)
          const scripts: any = await validateScripts(checked.def)
          if (!scripts.ok) return validationFailure(scripts.error)
          const stored = normalizeDef(checked.def)
          forgetObservedDependencies(`def:${stored.id}`)
          store.update(payload.id, stored)
          return ok({ def: stored })
        }

        case 'delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          forgetObservedDependencies(`def:${payload.id}`)
          return ok({ ...store.remove(payload.id), dependents: [] })
        }

        case 'platform/define': {
          if (!isRecord(payload) || !isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          const hasTemplate = payload.templateId !== undefined
          if (hasTemplate && (typeof payload.templateId !== 'string' || payload.templateId === '')) {
            return failure('bad-request', 'templateId', 'templateId must be a non-empty string')
          }
          const template = hasTemplate ? getTemplate(payload.templateId) : undefined
          if (hasTemplate && template === undefined) return failure('unknown-template', 'templateId', 'template does not exist')
          let platformInput = payload.platform
          if (template !== undefined) {
            const prepared: any = prepareTemplatePlatform(template, payload.platform, locale)
            if (!prepared.ok) return validationFailure(prepared.error)
            platformInput = prepared.platform
          }
          const checked: any = validatePlatform(withoutPreset(platformInput), {
            existing: store.platforms,
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
            platforms: catalog,
          })
          if (!checked.ok) return validationFailure(checked.error)
          const platformScripts: any = await validatePlatformScripts(checked.platform)
          if (!platformScripts.ok) return validationFailure(platformScripts.error)
          if (template === undefined) {
            store.definePlatform(checked.platform)
            return ok({ platform: checked.platform })
          }
          const runtime = createPlatformRuntime({
            id: String(checked.platform.id),
            label: typeof checked.platform.label === 'string' ? checked.platform.label : String(checked.platform.id),
            builtin: false,
            params: Array.isArray(checked.platform.params) ? checked.platform.params : [],
          })
          const platformsForDefs = presetCatalog([...current, runtime], locale)
          const usedIds = new Set(store.defs.map(def => def.id))
          const requestedDefs = materializeTemplateDefs(template.id, checked.platform.id, locale, usedIds)
          const existingDefs = [...store.defs]
          for (const def of requestedDefs) {
            const checkedDef: any = validateDef(def, {
              platforms: platformsForDefs,
              existing: existingDefs,
              isCreate: true,
              allowHttp: store.settings.allowHttp,
            })
            if (!checkedDef.ok) return validationFailure(checkedDef.error)
            const defScripts: any = await validateScripts(checkedDef.def)
            if (!defScripts.ok) return validationFailure(defScripts.error)
            existingDefs.push(def)
          }
          const storedDefs = requestedDefs.map(normalizeDef)
          store.definePlatformWithDefs(checked.platform, storedDefs)
          return ok({ platform: checked.platform, defs: storedDefs })
        }

        case 'platform/update': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          if (!isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          if (payload.platform.id !== payload.id) return failure('id-mismatch', 'id', 'platform id must match the target id')
          if (!store.platforms.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'platform does not exist')
          const previous = store.platforms.find(entry => entry.id === payload.id)
          const checked: any = validatePlatform(withoutPreset(payload.platform), {
            existing: store.platforms.filter(entry => entry.id !== payload.id),
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
            platforms: catalog,
          })
          if (!checked.ok) return validationFailure(checked.error)
          const platformScripts: any = await validatePlatformScripts(checked.platform)
          if (!platformScripts.ok) return validationFailure(platformScripts.error)
          for (const param of previous?.params ?? []) forgetObservedDependencies(`param:${payload.id}:${param.key}`)
          const stored = typeof previous?.preset === 'string' && previous.preset !== ''
            ? { ...checked.platform, preset: previous.preset }
            : checked.platform
          store.updatePlatform(payload.id, stored)
          return ok({ platform: stored })
        }

        case 'platform/delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          if (builtinIds().includes(payload.id)) return failure('builtin-platform', 'id', 'built-in platforms are read-only')
          if (!store.platforms.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'platform does not exist')
          const affected = store.defs.filter(def => def.platform === payload.id).map(def => def.id)
          const dependencies = collectScriptDependencies({ defs: store.defs, platforms: store.platforms })
          const referenced = dependencies.platformRefs.get(payload.id)
          const removedPlatform = store.platforms.find(entry => entry.id === payload.id)
          const ownParamOwners = new Set((removedPlatform?.params ?? []).map(param => `${payload.id}:${param.key}`))
          const affectedParams = referenced === undefined ? 0 : [...referenced.params].filter(owner => !ownParamOwners.has(owner)).length
          const affectedItems = referenced === undefined ? 0 : [...referenced.defs]
            .filter(id => store.defs.some(def => def.id === id && def.platform !== payload.id)).length
          for (const param of removedPlatform?.params ?? []) forgetObservedDependencies(`param:${payload.id}:${param.key}`)
          store.removePlatform(payload.id)
          return ok({ removed: payload.id, affected, affectedParams, affectedItems })
        }

        case 'platform/preview': {
          if (!isRecord(payload) || !isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          const preview = payload.platform
          const previewRuntime = createPlatformRuntime({
            id: String(preview.id ?? ''),
            label: typeof preview.label === 'string' ? preview.label : String(preview.id ?? ''),
            builtin: false,
            params: Array.isArray(preview.params) ? preview.params : [],
          })
          const previewEnv: any = {
            ...env,
            paramResolver: undefined,
            paramCache: new Map(),
            fnCache: new Map(),
            requestCache: new Map(),
            processEnv: env.processEnv ?? process.env,
          }
          const previewRuntimes = new Map(byId)
          previewRuntimes.set(previewRuntime.id, previewRuntime)
          previewEnv.runtimesById = previewRuntimes
          const resolver = createParamResolver(previewRuntimes, previewEnv, signal)
          const values = []
          for (const param of Array.isArray(preview.params) ? preview.params : []) {
            try {
              const value = await resolver.resolve(previewRuntime.id, param.key)
              values.push({
                key: param.key,
                label: param.label,
                type: param.type,
                value: param.type === 'secret' ? undefined : value,
                configured: true,
                error: null,
              })
            } catch (error) {
              values.push({
                key: param.key,
                label: param.label,
                type: param.type,
                value: undefined,
                configured: false,
                error: { code: error?.code ?? 'preview-failed', message: error?.message ?? 'preview failed' },
              })
            }
          }
          return ok({ values })
        }

        case 'layout': {
          const currentLayout = layout.load()
          return ok({ layout: currentLayout, revision: currentLayout.revision })
        }

        case 'layout/save': {
          if (!isRecord(payload) || !Number.isInteger(payload.revision)) return failure('bad-request', 'revision', 'revision is required')
          const checked: any = validateLayout(payload.layout)
          if (!checked.ok) return validationFailure(checked.error)
          const result = layout.save(payload.revision, payload.layout)
          return ok(result.conflict === true
            ? { conflict: true, layout: result.layout, revision: result.layout.revision }
            : { conflict: false, layout: result.layout, revision: result.layout.revision })
        }

        case 'settings': {
          if (!isRecord(payload) || !isRecord(payload.settings)) return failure('bad-request', 'settings', 'settings are required')
          const settings = store.setSettings(payload.settings)
          return ok({ settings, dataDir })
        }

        case 'credential/describe': {
          if (!isRecord(payload) || !isCredentialRef(payload.ref)) return failure('bad-request', 'ref', 'ref must be a credential reference')
          const service = credentialService()
          if (service === undefined) return ok({ available: false, configured: false, writable: false })
          const info = await service.describe(payload.ref)
          return ok({
            available: true,
            configured: info?.configured === true,
            writable: info?.writable === true,
            masked: typeof info?.masked === 'string' ? info.masked : undefined,
          })
        }

        case 'credential/set': {
          if (!isRecord(payload) || !isCredentialRef(payload.ref)) return failure('bad-request', 'ref', 'ref must be a credential reference')
          if (typeof payload.value !== 'string' || payload.value.trim() === '') {
            return failure('bad-request', 'value', 'value must be a non-empty secret')
          }
          const service = credentialService()
          if (service === undefined) return failure('credential-unavailable', 'ref', 'the host credential service is unavailable')
          await service.set(payload.ref, payload.value)
          return ok({ configured: true })
        }

        case 'credential/unset': {
          if (!isRecord(payload) || !isCredentialRef(payload.ref)) return failure('bad-request', 'ref', 'ref must be a credential reference')
          const service = credentialService()
          if (service === undefined) return failure('credential-unavailable', 'ref', 'the host credential service is unavailable')
          await service.unset(payload.ref)
          return ok({ configured: false })
        }

        case 'test': {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure('bad-request', 'def', 'def is required')
          const testId = typeof payload.def.id === 'string' ? payload.def.id : undefined
          let candidate
          const builtin = defs.find(entry => entry.id === testId && entry.locked === true)
          if (builtin !== undefined) {
            const checkedBuiltin: any = await validateBuiltinPatch(builtin, payload.def)
            if (checkedBuiltin.ok === false) return checkedBuiltin
            candidate = { ...builtin }
            if (Object.prototype.hasOwnProperty.call(checkedBuiltin, 'colorScript')) {
              if (checkedBuiltin.colorScript === '') delete candidate.colorScript
              else candidate.colorScript = checkedBuiltin.colorScript
            }
            if (checkedBuiltin.gaugeSize !== undefined) {
              candidate.display = { ...candidate.display, size: checkedBuiltin.gaugeSize }
            }
          } else {
            const checked: any = validateDef(payload.def, {
              platforms: catalog,
              existing: store.defs.filter(entry => entry.id !== testId),
              isCreate: true,
              allowHttp: store.settings.allowHttp,
            })
            if (!checked.ok) return validationFailure(checked.error)
            const scripts: any = await validateScripts(checked.def)
            if (!scripts.ok) return validationFailure(scripts.error)
            candidate = checked.def
          }
          const def = normalizeDef(candidate)
          const runtime: any = byId.get(def.platform)
          if (runtime === undefined) return failure('unknown-platform', 'platform', 'unknown platform')
          if (typeof runtime.probe !== 'function') return failure('probe-unavailable', 'def', 'this platform cannot probe')
          const probe = await runtime.probe(def, env, signal)
          return ok({
            status: probe.status,
            values: probeValue(probe.metric),
            shape: null,
            error: probe.error ?? probe.metric?.error ?? null,
          })
        }

        case 'script/format': {
          if (!isRecord(payload) || typeof payload.source !== 'string') return failure('bad-request', 'source', 'source is required')
          try {
            return ok({ source: formatScriptSource(payload.source) })
          } catch (error) {
            return failure(error?.code ?? 'invalid-script', error?.field ?? 'source', error?.message ?? 'the script is not valid JavaScript')
          }
        }

        case 'script/analyze': {
          if (!isRecord(payload) || typeof payload.source !== 'string') return failure('bad-request', 'source', 'source is required')
          if (payload.kind !== 'value' && payload.kind !== 'color') return failure('bad-request', 'kind', 'kind must be value or color')
          return ok({ runtime: scriptRuntimeOf(payload.source, payload.kind) })
        }

        default:
          return failure('unknown-endpoint', 'endpoint', `unknown endpoint: ${String(endpoint)}`)
      }
    } catch (error) {
      if (error !== null && typeof error === 'object' && typeof error.code === 'string') {
        return failure(error.code, error.field ?? 'handler', error.message ?? 'request failed')
      }
      return failure('internal', 'handler', 'unexpected failure')
    }
  }
}
