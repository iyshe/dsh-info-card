/** Private panel channel handlers: definitions, platforms, layout, settings, snapshot, test. */
import { mergedDefs } from '../catalog.ts'
import { validateDef, validateLayout, validatePlatform } from '../core/validate.ts'
import { isRecord } from '../core/path.ts'
import { isCredentialRef } from '../core/credential.ts'
import { createParamResolver } from '../core/resolver.ts'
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
  delete stored.fields
  if (def.format?.kind === 'link') {
    delete stored.value
    delete stored.extract
  }
  return stored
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
  return [{
    label: metric.label ?? '',
    text: metric.text ?? '',
    value: metric.value ?? null,
    percent: metric.percent ?? null,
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
          const platforms = await Promise.all(catalog.map(async entry => {
            const runtime = byId.get(entry.id)
            const status = runtime?.statusHook !== undefined ? await runtime.statusHook(env) : 'ready'
            return { ...entry, status }
          }))
          return ok({
            platforms,
            functions,
            signers,
            templates: templateCatalog(locale),
            defs,
            settings: store.settings,
            secretRefs: store.load().secretRefs,
            dataDir,
            corrupt: { metrics: store.corruptPath ?? null, layout: layout.corruptPath ?? null },
          })
        }

        case 'define': {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure('bad-request', 'def', 'def is required')
          const checked = checkDef(payload.def, { isCreate: true })
          if (!checked.ok) return validationFailure(checked.error)
          const stored = normalizeDef(checked.def)
          store.define(stored)
          return ok({ def: stored })
        }

        case 'update': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          const def = payload.def
          if (!isRecord(def)) return failure('bad-request', 'def', 'def is required')
          if (def.id !== payload.id) return failure('id-mismatch', 'id', 'definition id must match the target id')
          if (!store.defs.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'definition does not exist')
          const checked = checkDef(def, { isCreate: false })
          if (!checked.ok) return validationFailure(checked.error)
          const stored = normalizeDef(checked.def)
          store.update(payload.id, stored)
          return ok({ def: stored })
        }

        case 'delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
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
          const checked: any = validatePlatform(platformInput, {
            existing: store.platforms,
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
            platforms: catalog,
          })
          if (!checked.ok) return validationFailure(checked.error)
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
          const checked: any = validatePlatform(payload.platform, {
            existing: store.platforms.filter(entry => entry.id !== payload.id),
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
            platforms: catalog,
          })
          if (!checked.ok) return validationFailure(checked.error)
          store.updatePlatform(payload.id, payload.platform)
          return ok({ platform: payload.platform })
        }

        case 'platform/delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          if (builtinIds().includes(payload.id)) return failure('builtin-platform', 'id', 'built-in platforms are read-only')
          if (!store.platforms.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'platform does not exist')
          const affected = store.defs.filter(def => def.platform === payload.id).map(def => def.id)
          const token = `$${payload.id}.`
          const affectedParams = store.platforms
            .filter(platform => platform.id !== payload.id)
            .flatMap(platform => platform.params ?? [])
            .filter(param => typeof param.expression === 'string' && param.expression.includes(token)).length
          const affectedItems = store.defs.filter(def => def.platform !== payload.id && JSON.stringify(def).includes(token)).length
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
            exprAstCache: new Map(),
            exprCache: new Map(),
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
          const checked: any = validateDef(payload.def, {
            platforms: catalog,
            existing: store.defs.filter(entry => entry.id !== testId),
            isCreate: true,
            allowHttp: store.settings.allowHttp,
          })
          if (!checked.ok) return validationFailure(checked.error)
          const def = normalizeDef(checked.def)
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
