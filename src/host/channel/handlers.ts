/** Private panel channel handlers: definitions, platforms, layout, settings, snapshot, test. */
import { isRecord } from '../core/path.ts'
import { isCredentialRef } from '../core/credential.ts'
import { formatScriptSource } from '../core/script-format.ts'
import { scriptRuntimeOf } from '../core/script-mode.ts'
import { createManagement } from '../management.ts'

function ok(value) {
  return { ok: true, value }
}

function failure(code, field, message) {
  return { ok: false, error: { code, message, details: { field } } }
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

export function createHandlers({ store, layout, scheduler, presets, buildEnv, dataDir, credentials, management }: {
  store: any
  layout: any
  scheduler: any
  presets: any[] | (() => any[])
  buildEnv: (locale: string) => Record<string, any>
  dataDir: { path: string, source: string, reasons: string[] }
  credentials?: () => any
  management?: any
}) {
  const ops = management ?? createManagement({ store, layout, scheduler, presets, buildEnv, dataDir })
  const credentialService = () => credentials?.()

  return async function handle(endpoint, payload, signal) {
    try {
      const locale = isRecord(payload) && typeof payload.locale === 'string' ? payload.locale : 'en'

      switch (endpoint) {
        case 'ping':
          return ok({ ok: true, ts: Date.now() })

        case 'snapshot': {
          const ctx = ops.context(locale)
          const result = localize(scheduler.snapshot(ctx.defs, ctx.byId), ctx.defs)
          return ok({
            ...result,
            nextDueAt: scheduler.nextDueAt(ctx.defs, ctx.byId),
            revision: layout.load().revision,
            catalogRevision: ops.catalogRevision(),
            generatedAt: Date.now(),
          })
        }

        case 'refresh': {
          const force = isRecord(payload) && payload.force === true
          const rawMetrics = isRecord(payload) ? payload.metrics : undefined
          if (rawMetrics !== undefined
            && (!Array.isArray(rawMetrics) || rawMetrics.some(id => typeof id !== 'string' || id.length === 0 || id.length > 64))) {
            return failure('bad-request', 'metrics', 'metrics must be an array of metadata ids')
          }
          const requested = Array.isArray(rawMetrics) ? [...new Set(rawMetrics)].slice(0, 64) : []
          const ctx = ops.context(locale)
          const result = requested.length === 0
            ? await scheduler.refresh(ctx.defs, ctx.byId, ctx.env, { force, signal })
            : await scheduler.refresh(ctx.defs, ctx.byId, ctx.env, { force, signal, only: new Set(requested) })
          const localized = localize(result, ctx.defs)
          return ok({
            ...localized,
            nextDueAt: scheduler.nextDueAt(ctx.defs, ctx.byId),
            revision: layout.load().revision,
            catalogRevision: ops.catalogRevision(),
            generatedAt: Date.now(),
          })
        }

        case 'definitions':
          return ok(await ops.definitions(locale))

        case 'define':
          return ok(await ops.defineMetadata(payload))

        case 'update':
          return ok(await ops.updateMetadata(payload))

        case 'delete':
          return ok(await ops.deleteMetadata(payload))

        case 'platform/define':
          return ok(await ops.platformDefine(payload))

        case 'platform/update':
          return ok(await ops.platformUpdate(payload))

        case 'platform/delete':
          return ok(await ops.deletePlatform(payload))

        case 'platform/preview':
          return ok(await ops.platformPreview(payload, signal))

        case 'layout': {
          const currentLayout = layout.load()
          return ok({ layout: currentLayout, revision: currentLayout.revision })
        }

        case 'layout/save':
          return ok(await ops.saveLayout(payload))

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

        case 'test':
          return ok(await ops.testMetadata(payload, signal))

        case 'script/format': {
          if (!isRecord(payload) || typeof payload.source !== 'string') return failure('bad-request', 'source', 'source is required')
          try {
            return ok({ source: formatScriptSource(payload.source) })
          } catch (error: any) {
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
    } catch (error: any) {
      if (error !== null && typeof error === 'object' && typeof error.code === 'string') {
        return failure(error.code, error.field ?? 'handler', error.message ?? 'request failed')
      }
      return failure('internal', 'handler', 'unexpected failure')
    }
  }
}
