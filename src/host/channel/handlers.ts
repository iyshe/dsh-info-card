/** Private panel channel handlers: definitions, platforms, layout, settings, snapshot, test. */
import { validateDef, validateLayout, validatePlatform } from '../core/validate.ts'
import { isRecord } from '../core/path.ts'
import { isCredentialRef } from '../core/credential.ts'
import { assertPublicHost } from '../core/fetch-guard.ts'
import { presetCatalog } from '../presets/index.ts'
import { createHttpPreset } from '../presets/http.ts'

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
  return {
    ...def,
    label: typeof def.label === 'string' ? def.label.trim() : def.label,
    fields: isRecord(def.fields) ? def.fields : {},
  }
}

function metricShape(metric) {
  if (metric === undefined) return null
  return {
    value: typeof metric.value,
    limit: typeof metric.limit,
    percent: typeof metric.percent,
    resetsAt: typeof metric.resetsAt,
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

/**
 * Build the channel handler.
 * @param {{store: import('../stores/metrics-store.ts').MetricsStore, layout: import('../stores/layout-store.ts').LayoutStore, scheduler: import('../scheduler.ts').Scheduler, presets: Array<Record<string, any>> | (() => Array<Record<string, any>>), buildEnv: (locale: string) => Record<string, any>, dataDir: {path: string, source: string, reasons: string[]}, endpointCheck?: (def: any) => Promise<void>}} options
 */
export function createHandlers({ store, layout, scheduler, presets, buildEnv, dataDir, endpointCheck, assertHost, credentials }: {
  store: any
  layout: any
  scheduler: any
  presets: any[] | (() => any[])
  buildEnv: (locale: string) => Record<string, any>
  dataDir: { path: string, source: string, reasons: string[] }
  endpointCheck?: (def: any) => Promise<void>
  assertHost?: (url: URL) => Promise<void>
  credentials?: () => any
}) {
  const presetList = () => typeof presets === 'function' ? presets() : presets
  const builtinIds = () => presetList().filter(preset => preset.builtin === true).map(preset => preset.id)
  const checkEndpoint = endpointCheck ?? (async () => {})
  const checkHost = assertHost ?? assertPublicHost
  const credentialService = () => credentials?.()

  return async function handle(endpoint, payload, signal) {
    try {
      const locale = isRecord(payload) && typeof payload.locale === 'string' ? payload.locale : 'en'
      const env = buildEnv(locale)
      const current = presetList()
      const byId = new Map(current.map(preset => [preset.id, preset]))
      const catalog = presetCatalog(current)

      const checkDef = (def, { isCreate, allowSameId = false }): any => {
        const id = isRecord(def) && typeof def.id === 'string' ? def.id : undefined
        const existing = allowSameId ? store.defs.filter(entry => entry.id !== id) : store.defs
        return validateDef(def, {
          presets: catalog,
          existing,
          isCreate,
          allowHttp: store.settings.allowHttp,
        })
      }

      switch (endpoint) {
        case 'ping':
          return ok({ ok: true, ts: Date.now() })

        case 'snapshot': {
          const result = scheduler.snapshot(store.defs, byId)
          return ok({ ...result, nextDueAt: scheduler.nextDueAt(store.defs, byId), revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'refresh': {
          const force = isRecord(payload) && payload.force === true
          const result = await scheduler.refresh(store.defs, byId, env, { force, signal })
          return ok({ ...result, nextDueAt: scheduler.nextDueAt(store.defs, byId), revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'definitions': {
          const platforms = await Promise.all(catalog.map(async entry => {
            const preset = byId.get(entry.id)
            const status = preset?.statusHook !== undefined ? await preset.statusHook(env) : entry.status
            return { ...entry, status }
          }))
          return ok({
            presets: catalog,
            platforms,
            defs: store.defs,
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
          await checkEndpoint(payload.def)
          const stored = normalizeDef(payload.def)
          store.define(stored)
          return ok({ def: stored })
        }

        case 'update': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          const def = payload.def
          if (!isRecord(def)) return failure('bad-request', 'def', 'def is required')
          if (def.id !== payload.id) return failure('id-mismatch', 'id', 'definition id must match the target id')
          if (!store.defs.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'definition does not exist')
          const checked = checkDef(def, { isCreate: false, allowSameId: true })
          if (!checked.ok) return validationFailure(checked.error)
          await checkEndpoint(def)
          const stored = normalizeDef(def)
          store.update(payload.id, stored)
          return ok({ def: stored })
        }

        case 'delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          return ok(store.remove(payload.id))
        }

        case 'platform/define': {
          if (!isRecord(payload) || !isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          const checked: any = validatePlatform(payload.platform, {
            existing: store.platforms,
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
          })
          if (!checked.ok) return validationFailure(checked.error)
          await checkHost(new URL(payload.platform.baseUrl))
          store.definePlatform(payload.platform)
          return ok({ platform: payload.platform })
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
          })
          if (!checked.ok) return validationFailure(checked.error)
          await checkHost(new URL(payload.platform.baseUrl))
          store.updatePlatform(payload.id, payload.platform)
          return ok({ platform: payload.platform })
        }

        case 'platform/delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          if (builtinIds().includes(payload.id)) return failure('builtin-platform', 'id', 'built-in platforms are read-only')
          if (!store.platforms.some(entry => entry.id === payload.id)) return failure('missing-id', 'id', 'platform does not exist')
          const affected = store.defs.filter(def => def.preset === payload.id).map(def => def.id)
          store.removePlatform(payload.id)
          return ok({ removed: payload.id, affected })
        }

        case 'platform/test': {
          if (!isRecord(payload) || !isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          if (!isRecord(payload) || typeof payload.interface !== 'string') return failure('bad-request', 'interface', 'interface is required')
          const checked: any = validatePlatform(payload.platform, {
            existing: store.platforms.filter(entry => entry.id !== payload.platform.id),
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
          })
          if (!checked.ok) return validationFailure(checked.error)
          await checkHost(new URL(payload.platform.baseUrl))
          const preset = createHttpPreset(payload.platform)
          const probe = await preset.probe({
            id: 'platform-probe',
            label: 'probe',
            preset: payload.platform.id,
            interface: payload.interface,
            fields: isRecord(payload.fields) ? payload.fields : {},
          }, env, signal)
          return ok({ status: probe.status, shape: probe.shape ?? null, error: probe.error ?? null })
        }

        case 'layout': {
          const current = layout.load()
          return ok({ layout: current, revision: current.revision })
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
          const checked = checkDef(payload.def, { isCreate: true, allowSameId: true })
          if (!checked.ok) return validationFailure(checked.error)
          await checkEndpoint(checked.def)
          const preset: any = byId.get(checked.def.preset)
          if (preset === undefined) return failure('unknown-preset', 'preset', 'unknown preset')
          const def = normalizeDef(checked.def)
          if (typeof preset.probe === 'function') {
            const probe = await preset.probe(def, env, signal)
            return ok({
              status: probe.status,
              values: probeValue(probe.metric),
              shape: probe.shape ?? null,
              error: probe.error ?? probe.metric?.error ?? null,
            })
          }
          const metrics = await preset.read([def], env, signal)
          const metric = metrics.get(def.id)
          return ok({
            status: metric?.status ?? 'error',
            values: probeValue(metric),
            shape: metricShape(metric),
            error: metric?.error ?? null,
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