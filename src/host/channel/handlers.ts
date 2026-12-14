/** Private panel channel handlers: definitions, platforms, layout, settings, snapshot, test. */
import { mergedDefs } from '../catalog.ts'
import { validateDef, validateLayout, validatePlatform } from '../core/validate.ts'
import { isRecord } from '../core/path.ts'
import { isCredentialRef } from '../core/credential.ts'
import { assertPublicHost } from '../core/fetch-guard.ts'
import { findReferenceCycle, isReference, referenceValue, refCountsOf, refsOf } from '../core/references.ts'
import { platformTypeCatalog, presetCatalog } from '../presets/index.ts'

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
    fields: isRecord(def.fields) ? def.fields : {},
  }
  // A shaped interface produces the value itself, so a definition that omitted
  // the extraction block gets the neutral placeholder every adapter ignores.
  if (isRecord(def.extract)) stored.extract = def.extract
  else if (def.format?.kind !== 'link') stored.extract = { value: '$' }
  else delete stored.extract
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
      const defs = mergedDefs(store, locale)

      const checkDef = (def, { isCreate, allowSameId = false }): any => {
        const id = isRecord(def) && typeof def.id === 'string' ? def.id : undefined
        const existing = allowSameId ? store.defs.filter(entry => entry.id !== id) : store.defs
        const checked: any = validateDef(def, {
          presets: catalog,
          existing,
          isCreate,
          allowHttp: store.settings.allowHttp,
        })
        if (!checked.ok) return checked
        // A candidate may reference another definition and that one may reference
        // it back: validation sees one definition at a time, so the cycle check
        // runs against the merged graph with the candidate substituted in place.
        const merged = mergedDefs(store, locale)
        const graph = merged.some(entry => entry.id === checked.def.id)
          ? merged.map(entry => entry.id === checked.def.id ? checked.def : entry)
          : [...merged, checked.def]
        const cycle = findReferenceCycle(graph, checked.def.id)
        if (cycle !== undefined) {
          return {
            ok: false,
            error: { code: 'reference-cycle', field: `fields.${cycle.field}`, message: 'this reference would create a cycle' },
          }
        }
        return checked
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
          let result
          if (requested.length === 0) {
            result = await scheduler.refresh(defs, byId, env, { force, signal })
          } else {
            // A card refresh follows its reference chain: a consumer whose donor
            // has no value yet must pull that donor in the same pass.
            const byDefId = new Map(defs.map(def => [def.id, def]))
            const targets = new Set<string>()
            const visit = (id: string) => {
              if (targets.has(id)) return
              const def = byDefId.get(id)
              if (def === undefined) return
              targets.add(id)
              for (const ref of refsOf(def)) visit(ref.id)
            }
            for (const id of requested) visit(id)
            result = targets.size === 0
              ? scheduler.snapshot(defs, byId)
              : await scheduler.refresh(defs, byId, env, { force, signal, only: targets })
          }
          const localized = localize(result, defs)
          return ok({ ...localized, nextDueAt: scheduler.nextDueAt(defs, byId), revision: layout.load().revision, generatedAt: Date.now() })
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
            platformTypes: platformTypeCatalog(),
            defs,
            references: refCountsOf(defs),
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
          const checked = checkDef(def, { isCreate: false, allowSameId: true })
          if (!checked.ok) return validationFailure(checked.error)
          await checkEndpoint(def)
          const stored = normalizeDef(checked.def)
          store.update(payload.id, stored)
          return ok({ def: stored })
        }

        case 'delete': {
          if (!isRecord(payload) || typeof payload.id !== 'string') return failure('bad-request', 'id', 'id is required')
          const dependents = store.defs
            .filter(def => refsOf(def).some(ref => ref.id === payload.id))
            .map(def => def.id)
          return ok({ ...store.remove(payload.id), dependents })
        }

        case 'platform/define': {
          if (!isRecord(payload) || !isRecord(payload.platform)) return failure('bad-request', 'platform', 'platform is required')
          const checked: any = validatePlatform(payload.platform, {
            existing: store.platforms,
            builtin: builtinIds(),
            allowHttp: store.settings.allowHttp,
            platformTypes: platformTypeCatalog(),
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
            platformTypes: platformTypeCatalog(),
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
          const def = normalizeDef(checked.def)
          const defsById = new Map(defs.map(entry => [entry.id, entry]))
          defsById.set(def.id, def)
          const testValues = new Map()
          const reading = new Set()

          async function valueForTest(id, depth) {
            if (testValues.has(id)) return testValues.get(id)
            const cached = scheduler.valueText(id)
            if (cached !== undefined) {
              testValues.set(id, cached)
              return cached
            }
            const donor = defsById.get(id)
            if (donor === undefined || depth > 8 || reading.has(id)) return undefined
            reading.add(id)
            const resolvedDonor = await resolveDefForTest(donor, depth + 1)
            reading.delete(id)
            if (resolvedDonor === undefined) return undefined
            const donorPreset: any = byId.get(resolvedDonor.preset)
            if (donorPreset === undefined) return undefined
            let donorMetrics
            try {
              donorMetrics = await donorPreset.read([resolvedDonor], env, signal)
            } catch {
              return undefined
            }
            const text = referenceValue(donorMetrics.get(resolvedDonor.id))
            if (text !== undefined) testValues.set(id, text)
            return text
          }

          async function resolveDefForTest(entry, depth) {
            if (depth > 8) return undefined
            const fields = {}
            for (const [field, value] of Object.entries(entry.fields ?? {})) {
              if (!isReference(value)) {
                fields[field] = value
                continue
              }
              const text = await valueForTest((value as { ref: string }).ref, depth)
              if (text === undefined) return undefined
              fields[field] = text
            }
            return { ...entry, fields }
          }

          const resolved = await resolveDefForTest(def, 0)
          if (resolved === undefined) {
            return ok({
              status: 'unconfigured',
              values: [],
              shape: null,
              error: { code: 'missing-input', message: 'referenced metadata is not available' },
            })
          }
          const preset: any = byId.get(resolved.preset)
          if (preset === undefined) return failure('unknown-preset', 'preset', 'unknown preset')
          if (typeof preset.probe === 'function') {
            const probe = await preset.probe(resolved, env, signal)
            return ok({
              status: probe.status,
              values: probeValue(probe.metric),
              shape: probe.shape ?? null,
              error: probe.error ?? probe.metric?.error ?? null,
            })
          }
          const metrics = await preset.read([resolved], env, signal)
          const metric = metrics.get(resolved.id)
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
