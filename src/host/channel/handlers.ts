/** Private panel channel handlers: definitions, layout, settings, snapshot, test. */
import { validateDef, validateLayout } from '../core/validate.ts'
import { isRecord } from '../core/path.ts'
import { assertPublicHost } from '../core/fetch-guard.ts'
import { presetCatalog } from '../presets/index.ts'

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
  const next = { ...def, label: typeof def.label === 'string' ? def.label.trim() : def.label }
  next.fields = isRecord(def.fields) ? def.fields : {}
  if (next.preset === 'custom') {
    next.request = { method: 'GET', ...def.request, auth: def.request?.auth ?? { type: 'none' } }
  }
  return next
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
 * @param {{store: import('../stores/metrics-store.ts').MetricsStore, layout: import('../stores/layout-store.ts').LayoutStore, scheduler: import('../scheduler.ts').Scheduler, presets: Array<Record<string, any>>, buildEnv: (locale: string) => Record<string, any>, dataDir: {path: string, source: string, reasons: string[]}}} options
 */
export function createHandlers({ store, layout, scheduler, presets, buildEnv, dataDir, endpointCheck }: {
  store: any
  layout: any
  scheduler: any
  presets: any[]
  buildEnv: (locale: string) => Record<string, any>
  dataDir: { path: string, source: string, reasons: string[] }
  endpointCheck?: (def: any) => Promise<void>
}) {
  const byId = new Map(presets.map(preset => [preset.id, preset]))
  const catalog = presetCatalog(presets)

  const checkDef = (def: any, { isCreate, allowSameId = false }: { isCreate: boolean, allowSameId?: boolean }): any => {
    const id = isRecord(def) && typeof def.id === 'string' ? def.id : undefined
    const existing = allowSameId ? store.defs.filter(entry => entry.id !== id) : store.defs
    return validateDef(def, {
      presets: catalog,
      existing,
      isCreate,
      allowHttp: store.settings.allowHttp,
    })
  }

  const checkEndpoint = endpointCheck ?? (async def => {
    if (def.preset !== 'custom') return
    await assertPublicHost(new URL(def.request.url))
  })

  return async function handle(endpoint, payload, signal) {
    try {
      switch (endpoint) {
        case 'ping':
          return ok({ ok: true, ts: Date.now() })

        case 'snapshot': {
          const result = scheduler.snapshot(store.defs, byId)
          return ok({ ...result, revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'refresh': {
          const locale = isRecord(payload) && typeof payload.locale === 'string' ? payload.locale : 'en'
          const force = isRecord(payload) && payload.force === true
          const result = await scheduler.refresh(store.defs, byId, buildEnv(locale), { force, signal })
          return ok({ ...result, revision: layout.load().revision, generatedAt: Date.now() })
        }

        case 'definitions':
          return ok({
            presets: catalog,
            defs: store.defs,
            settings: store.settings,
            secretRefs: store.load().secretRefs,
            dataDir,
            corrupt: { metrics: store.corruptPath ?? null, layout: layout.corruptPath ?? null },
          })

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
          scheduler.setMinInterval(settings.refreshMinIntervalMs)
          return ok({ settings, dataDir })
        }

        case 'test': {
          if (!isRecord(payload) || !isRecord(payload.def)) return failure('bad-request', 'def', 'def is required')
          const checked = checkDef(payload.def, { isCreate: true, allowSameId: true })
          if (!checked.ok) return validationFailure(checked.error)
          await checkEndpoint(checked.def)
          const preset: any = byId.get(checked.def.preset)
          const locale = typeof payload.locale === 'string' ? payload.locale : 'en'
          const def = normalizeDef(checked.def)
          const env = buildEnv(locale)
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