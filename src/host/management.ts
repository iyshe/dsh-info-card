/** Shared info-card management operations used by the panel channel and Agent tools. */
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { mergedDefs } from './catalog.ts'
import { metricIdsOf, normalizeCard } from './core/cards.ts'
import { DEFAULT_GAUGE_SIZE, isGaugeSize } from './core/display.ts'
import { isRecord } from './core/path.ts'
import { collectScriptDependencies } from './core/script-deps.ts'
import { forgetObservedDependencies } from './core/script-context.ts'
import { scriptApiCatalog } from './core/script-api.ts'
import { scriptRuntimeOf } from './core/script-mode.ts'
import { validateDef, validateLayout, validatePlatform, validatePlatformScripts, validateScripts } from './core/validate.ts'
import { createParamResolver } from './core/resolver.ts'
import { createPlatformRuntime } from './presets/runtime.ts'
import { functionCatalog, presetCatalog, signerCatalog } from './presets/index.ts'
import { getTemplate, materializeTemplateDefs, prepareTemplatePlatform, templateCatalog } from './templates/index.ts'

function fail(code: string, field: string, message: string): never {
  const error: any = new Error(message)
  error.name = 'ManagementError'
  error.code = code
  error.field = field
  throw error
}

function failFrom(error: any): never {
  fail(error?.code ?? 'invalid', error?.field ?? 'request', error?.message ?? 'request failed')
}

function normalizeDef(def: any) {
  return {
    ...def,
    label: typeof def.label === 'string' ? def.label.trim() : def.label,
  }
}

/** Preset provenance is server-managed; submitted platform payloads never set it. */
function withoutPreset(platform: any) {
  const { preset: _preset, ...rest } = platform
  return rest
}

function hasOwn(value: any, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function clone<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value))
}

function localeOf(payload: any) {
  return isRecord(payload) && typeof payload.locale === 'string' && payload.locale !== '' ? payload.locale : 'en'
}

function probeValue(metric: any) {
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

function publicParams(params: any) {
  if (!Array.isArray(params)) return []
  return params.map(param => {
    const next: any = {
      key: param?.key,
      label: param?.label,
      type: param?.type,
      ...(param?.options === undefined ? {} : { options: clone(param.options) }),
      ...(param?.env === undefined ? {} : { env: param.env }),
      ...(param?.ref === undefined ? {} : { ref: param.ref }),
      ...(param?.help === undefined ? {} : { help: param.help }),
    }
    if (param?.type !== 'secret' && param?.value !== undefined) next.value = clone(param.value)
    return next
  })
}

/** Remove any leftover literal value from secret parameters before showing them to an Agent. */
function publicPlatform(platform: any) {
  const next = clone(platform)
  if (Array.isArray(next.params)) {
    next.params = next.params.map((param: any) => {
      if (param?.type !== 'secret') return param
      const { value: _value, ...rest } = param
      return rest
    })
  }
  return next
}

export function createManagement(deps: {
  store: any
  layout: any
  scheduler: any
  presets: any[] | (() => any[])
  buildEnv: (locale: string) => Record<string, any>
  dataDir: { path: string, source: string, reasons: string[] }
}) {
  const { store, layout, scheduler, presets, buildEnv, dataDir } = deps
  let catalogRevisionCounter = 0
  let writeQueue: Promise<any> = Promise.resolve()

  const presetList = () => typeof presets === 'function' ? presets() : presets
  const builtinIds = () => presetList().filter(preset => preset.builtin === true).map(preset => preset.id)
  const bumpCatalog = () => { catalogRevisionCounter += 1 }

  function serialize<T>(task: () => T | Promise<T>): Promise<T> {
    const result = writeQueue.then(task, task) as Promise<T>
    writeQueue = result.then(() => undefined, () => undefined)
    return result
  }

  function context(locale = 'en') {
    const activeLocale = typeof locale === 'string' && locale !== '' ? locale : 'en'
    const env = buildEnv(activeLocale)
    env.nodeModuleDir = join(dataDir.path, 'node')
    const current = presetList()
    const byId = new Map(current.map((preset: any) => [preset.id, preset]))
    env.runtimesById = byId
    const catalog = presetCatalog(current, activeLocale)
    const functions = functionCatalog(activeLocale)
    const signers = signerCatalog(activeLocale)
    const defs = mergedDefs(store, activeLocale)
    return { locale: activeLocale, env, current, byId, catalog, functions, signers, defs }
  }

  function checkDef(ctx: any, def: any, isCreate: boolean) {
    const checked: any = validateDef(def, {
      platforms: ctx.catalog,
      existing: store.defs,
      isCreate,
      allowHttp: store.settings.allowHttp,
    })
    if (!checked.ok) failFrom(checked.error)
    return checked.def
  }

  async function checkScripts(def: any) {
    const scripts: any = await validateScripts(def)
    if (!scripts.ok) failFrom(scripts.error)
  }

  /** The same built-in override rules the panel's metadata editor submits. */
  async function checkBuiltinPatch(builtin: any, def: any) {
    const gauge = builtin?.display?.type === 'gauge'
    const extra = Object.keys(def).filter(key => key !== 'id' && key !== 'colorScript' && !(gauge && key === 'display'))
    if (extra.length > 0) {
      fail('builtin-readonly', extra[0], 'built-in metadata only allows editing the color function and gauge size')
    }
    let colorScript: any
    if (def.colorScript !== undefined) {
      if (typeof def.colorScript !== 'string') {
        fail('invalid-script', 'colorScript', 'a color script must be text')
      }
      colorScript = def.colorScript.trim()
      if (colorScript !== '') {
        const scripts: any = await validateScripts({ colorScript })
        if (!scripts.ok) failFrom(scripts.error)
      }
    }
    let gaugeSize: any
    if (gauge && def.display !== undefined) {
      if (!isRecord(def.display)) fail('invalid-display', 'display', 'display must be an object')
      const extraDisplay = Object.keys(def.display).filter(key => key !== 'size')
      if (extraDisplay.length > 0) {
        fail('builtin-readonly', `display.${extraDisplay[0]}`, 'built-in metadata only allows editing the gauge size')
      }
      if (!isGaugeSize(def.display.size)) {
        fail('invalid-display', 'display.size', 'display.size must be mini, small, default or large')
      }
      gaugeSize = def.display.size
    }
    return {
      ...(colorScript === undefined ? {} : { colorScript }),
      ...(gaugeSize === undefined ? {} : { gaugeSize }),
    }
  }

  async function prepareMetadataTest(payload: any) {
    if (!isRecord(payload) || !isRecord(payload.def)) fail('bad-request', 'def', 'def is required')
    const ctx = context(localeOf(payload))
    const def = payload.def
    const testId = typeof def.id === 'string' ? def.id : undefined
    const builtin = ctx.defs.find((entry: any) => entry.id === testId && entry.locked === true)
    let candidate: any
    if (builtin !== undefined) {
      const checkedBuiltin: any = await checkBuiltinPatch(builtin, def)
      candidate = { ...builtin }
      if (hasOwn(checkedBuiltin, 'colorScript')) {
        if (checkedBuiltin.colorScript === '') delete candidate.colorScript
        else candidate.colorScript = checkedBuiltin.colorScript
      }
      if (checkedBuiltin.gaugeSize !== undefined) {
        candidate.display = { ...candidate.display, size: checkedBuiltin.gaugeSize }
      }
    } else {
      const checked: any = validateDef(payload.def, {
        platforms: ctx.catalog,
        existing: store.defs.filter((entry: any) => entry.id !== testId),
        isCreate: true,
        allowHttp: store.settings.allowHttp,
      })
      if (!checked.ok) failFrom(checked.error)
      await checkScripts(checked.def)
      candidate = checked.def
    }
    return { ctx, candidate }
  }

  async function prepareMetadataSave(action: 'create' | 'update', payload: any) {
    const locale = localeOf(payload)
    const ctx = context(locale)
    if (action === 'create') {
      if (!isRecord(payload) || !isRecord(payload.def)) fail('bad-request', 'def', 'def is required')
      const checked: any = validateDef(payload.def, {
        platforms: ctx.catalog,
        existing: store.defs,
        isCreate: true,
        allowHttp: store.settings.allowHttp,
      })
      if (!checked.ok) failFrom(checked.error)
      await checkScripts(checked.def)
      return { kind: 'user', def: normalizeDef(checked.def), locale }
    }

    if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
    if (!isRecord(payload.def)) fail('bad-request', 'def', 'def is required')
    if (payload.def.id !== payload.id) fail('id-mismatch', 'id', 'definition id must match the target id')
    const builtin = ctx.defs.find((entry: any) => entry.id === payload.id && entry.locked === true)
    if (builtin !== undefined) {
      const patch = await checkBuiltinPatch(builtin, payload.def)
      return { kind: 'builtin', builtin, patch, locale }
    }
    if (!store.defs.some((entry: any) => entry.id === payload.id)) fail('missing-id', 'id', 'definition does not exist')
    const checked: any = validateDef(payload.def, {
      platforms: ctx.catalog,
      existing: store.defs,
      isCreate: false,
      allowHttp: store.settings.allowHttp,
    })
    if (!checked.ok) failFrom(checked.error)
    await checkScripts(checked.def)
    return { kind: 'user', def: normalizeDef(checked.def), locale }
  }

  async function testMetadata(payload: any, signal?: AbortSignal) {
    const { ctx, candidate } = await prepareMetadataTest(payload)
    const def = normalizeDef(candidate)
    const runtime: any = ctx.byId.get(def.platform)
    if (runtime === undefined) fail('unknown-platform', 'platform', 'unknown platform')
    if (typeof runtime.probe !== 'function') fail('probe-unavailable', 'def', 'this platform cannot probe')
    const probe = await runtime.probe(def, ctx.env, signal)
    return {
      status: probe.status,
      values: probeValue(probe.metric),
      shape: null,
      error: probe.error ?? probe.metric?.error ?? null,
    }
  }

  async function defineMetadata(payload: any) {
    return serialize(async () => {
      const prepared = await prepareMetadataSave('create', payload)
      if (prepared.kind !== 'user') fail('bad-request', 'def', 'def is required')
      forgetObservedDependencies(`def:${prepared.def.id}`)
      store.define(prepared.def)
      bumpCatalog()
      return { def: prepared.def }
    })
  }

  async function updateMetadata(payload: any) {
    return serialize(async () => {
      const prepared = await prepareMetadataSave('update', payload)
      if (prepared.kind === 'builtin') {
        if (hasOwn(prepared.patch, 'colorScript')) store.setBuiltinColor(payload.id, prepared.patch.colorScript)
        if (prepared.patch.gaugeSize !== undefined) store.setBuiltinGaugeSize(payload.id, prepared.patch.gaugeSize)
        forgetObservedDependencies(`def:${payload.id}`)
        bumpCatalog()
        const updated = mergedDefs(store, prepared.locale).find((entry: any) => entry.id === payload.id)
        return { def: updated }
      }
      forgetObservedDependencies(`def:${prepared.def.id}`)
      store.update(payload.id, prepared.def)
      bumpCatalog()
      return { def: prepared.def }
    })
  }

  async function deleteMetadata(payload: any, expectation?: any) {
    return serialize(async () => {
      if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
      const id = payload.id
      const locale = localeOf(payload)
      const existing = mergedDefs(store, locale).find((entry: any) => entry.id === id)
      if (existing === undefined) {
        if (expectation !== undefined) fail('conflict', 'id', 'metadata changed while waiting for approval; nothing was deleted')
        fail('missing-id', 'id', 'definition does not exist')
      }
      if (existing.locked === true) fail('builtin-readonly', 'id', 'built-in metadata cannot be deleted')
      const impact = metadataImpact(id, locale)
      if (expectation !== undefined && JSON.stringify(impact) !== JSON.stringify(expectation)) {
        fail('conflict', 'id', 'metadata impact changed while waiting for approval; nothing was deleted')
      }
      forgetObservedDependencies(`def:${id}`)
      store.remove(id)
      bumpCatalog()
      return {
        removed: id,
        dependents: [],
        affectedCards: impact.cardCount,
        affectedCells: impact.cellCount,
        cards: impact.cards,
      }
    })
  }

  function cardsReferencing(metricIds: Iterable<string>) {
    const wanted = new Set(metricIds)
    const cards: any[] = []
    let cellCount = 0
    for (const card of layout.load().cards ?? []) {
      let cells = 0
      for (const row of Array.isArray(card?.rows) ? card.rows : []) {
        for (const cell of Array.isArray(row?.cells) ? row.cells : []) {
          if (wanted.has(cell?.metric)) cells += 1
        }
      }
      if (cells > 0) {
        cards.push({ id: card.id, label: card.label ?? null, cells })
        cellCount += cells
      }
    }
    return { cards, cardCount: cards.length, cellCount }
  }

  function metadataImpact(id: string, locale = 'en') {
    const def = mergedDefs(store, locale).find((entry: any) => entry.id === id)
    if (def === undefined) fail('missing-id', 'id', 'definition does not exist')
    return {
      id,
      label: def.label ?? id,
      locked: def.locked === true,
      ...cardsReferencing([id]),
    }
  }

  function platformImpact(id: string, locale = 'en') {
    const ctx = context(locale)
    const entry: any = ctx.catalog.find((platform: any) => platform.id === id)
    const stored: any = store.platforms.find((platform: any) => platform.id === id)
    if (entry === undefined && stored === undefined) fail('missing-id', 'id', 'platform does not exist')
    const affected = store.defs.filter((def: any) => def.platform === id).map((def: any) => def.id)
    const dependencies = collectScriptDependencies({ defs: store.defs, platforms: store.platforms })
    const referenced = dependencies.platformRefs.get(id)
    const ownParamOwners = new Set((stored?.params ?? []).map((param: any) => `${id}:${param.key}`))
    const affectedParams = referenced === undefined ? 0 : [...referenced.params].filter(owner => !ownParamOwners.has(owner)).length
    const affectedItems = referenced === undefined ? 0 : [...referenced.defs]
      .filter(defId => store.defs.some((def: any) => def.id === defId && def.platform !== id)).length
    const affectedIds = new Set([...affected, ...(referenced?.defs ?? [])])
    return {
      id,
      label: entry?.label ?? stored?.label ?? id,
      builtin: entry?.builtin === true,
      affected,
      affectedParams,
      affectedItems,
      ...cardsReferencing(affectedIds),
    }
  }

  async function deletePlatform(payload: any, expectation?: any) {
    return serialize(async () => {
      if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
      const id = payload.id
      const locale = localeOf(payload)
      if (builtinIds().includes(id)) fail('builtin-platform', 'id', 'built-in platforms are read-only')
      if (!store.platforms.some((entry: any) => entry.id === id)) fail('missing-id', 'id', 'platform does not exist')
      const impact = platformImpact(id, locale)
      if (expectation !== undefined && JSON.stringify(impact) !== JSON.stringify(expectation)) {
        fail('conflict', 'id', 'platform impact changed while waiting for approval; nothing was deleted')
      }
      const removedPlatform = store.platforms.find((entry: any) => entry.id === id)
      for (const param of removedPlatform?.params ?? []) forgetObservedDependencies(`param:${id}:${param.key}`)
      store.removePlatform(id)
      bumpCatalog()
      return {
        removed: id,
        affected: impact.affected,
        affectedParams: impact.affectedParams,
        affectedItems: impact.affectedItems,
        affectedCards: impact.cardCount,
        affectedCells: impact.cellCount,
        cards: impact.cards,
      }
    })
  }

  async function platformDefine(payload: any) {
    return serialize(async () => {
      const locale = localeOf(payload)
      const ctx = context(locale)
      if (!isRecord(payload) || !isRecord(payload.platform)) fail('bad-request', 'platform', 'platform is required')
      const hasTemplate = payload.templateId !== undefined
      if (hasTemplate && (typeof payload.templateId !== 'string' || payload.templateId === '')) {
        fail('bad-request', 'templateId', 'templateId must be a non-empty string')
      }
      const template = hasTemplate ? getTemplate(payload.templateId) : undefined
      if (hasTemplate && template === undefined) fail('unknown-template', 'templateId', 'template does not exist')
      let platformInput = payload.platform
      if (template !== undefined) {
        const prepared: any = prepareTemplatePlatform(template, payload.platform, locale)
        if (!prepared.ok) failFrom(prepared.error)
        platformInput = prepared.platform
      }
      const checked: any = validatePlatform(withoutPreset(platformInput), {
        existing: store.platforms,
        builtin: builtinIds(),
        allowHttp: store.settings.allowHttp,
        platforms: ctx.catalog,
      })
      if (!checked.ok) failFrom(checked.error)
      const platformScripts: any = await validatePlatformScripts(checked.platform)
      if (!platformScripts.ok) failFrom(platformScripts.error)
      if (template === undefined) {
        store.definePlatform(checked.platform)
        bumpCatalog()
        return { platform: checked.platform }
      }
      const runtime = createPlatformRuntime({
        id: String(checked.platform.id),
        label: typeof checked.platform.label === 'string' ? checked.platform.label : String(checked.platform.id),
        builtin: false,
        params: Array.isArray(checked.platform.params) ? checked.platform.params : [],
      })
      const platformsForDefs = presetCatalog([...ctx.current, runtime], locale)
      const usedIds = new Set(store.defs.map((def: any) => def.id))
      const requestedDefs: any[] = materializeTemplateDefs(template.id, checked.platform.id, locale, usedIds)
      const existingDefs = [...store.defs]
      for (const def of requestedDefs) {
        const checkedDef: any = validateDef(def, {
          platforms: platformsForDefs,
          existing: existingDefs,
          isCreate: true,
          allowHttp: store.settings.allowHttp,
        })
        if (!checkedDef.ok) failFrom(checkedDef.error)
        const defScripts: any = await validateScripts(checkedDef.def)
        if (!defScripts.ok) failFrom(defScripts.error)
        existingDefs.push(def)
      }
      const storedDefs = requestedDefs.map(normalizeDef)
      store.definePlatformWithDefs(checked.platform, storedDefs)
      bumpCatalog()
      return { platform: checked.platform, defs: storedDefs }
    })
  }

  async function platformUpdate(payload: any) {
    return serialize(async () => {
      const locale = localeOf(payload)
      const ctx = context(locale)
      if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
      if (!isRecord(payload.platform)) fail('bad-request', 'platform', 'platform is required')
      if (payload.platform.id !== payload.id) fail('id-mismatch', 'id', 'platform id must match the target id')
      if (builtinIds().includes(payload.id)) fail('builtin-platform', 'id', 'built-in platforms are read-only')
      if (!store.platforms.some((entry: any) => entry.id === payload.id)) fail('missing-id', 'id', 'platform does not exist')
      const previous = store.platforms.find((entry: any) => entry.id === payload.id)
      const checked: any = validatePlatform(withoutPreset(payload.platform), {
        existing: store.platforms.filter((entry: any) => entry.id !== payload.id),
        builtin: builtinIds(),
        allowHttp: store.settings.allowHttp,
        platforms: ctx.catalog,
      })
      if (!checked.ok) failFrom(checked.error)
      const platformScripts: any = await validatePlatformScripts(checked.platform)
      if (!platformScripts.ok) failFrom(platformScripts.error)
      for (const param of previous?.params ?? []) forgetObservedDependencies(`param:${payload.id}:${param.key}`)
      const stored = typeof previous?.preset === 'string' && previous.preset !== ''
        ? { ...checked.platform, preset: previous.preset }
        : checked.platform
      store.updatePlatform(payload.id, stored)
      bumpCatalog()
      return { platform: stored }
    })
  }

  async function platformPreview(payload: any, signal?: AbortSignal) {
    if (!isRecord(payload) || !isRecord(payload.platform)) fail('bad-request', 'platform', 'platform is required')
    const locale = localeOf(payload)
    const ctx = context(locale)
    const preview = payload.platform
    const previewRuntime = createPlatformRuntime({
      id: String(preview.id ?? ''),
      label: typeof preview.label === 'string' ? preview.label : String(preview.id ?? ''),
      builtin: false,
      params: Array.isArray(preview.params) ? preview.params : [],
    })
    const previewEnv: any = {
      ...ctx.env,
      paramResolver: undefined,
      paramCache: new Map(),
      fnCache: new Map(),
      requestCache: new Map(),
      processEnv: ctx.env.processEnv ?? process.env,
    }
    const previewRuntimes = new Map(ctx.byId)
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
      } catch (error: any) {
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
    return { values }
  }

  async function saveLayout(payload: any) {
    return serialize(async () => {
      if (!isRecord(payload) || !Number.isInteger(payload.revision)) fail('bad-request', 'revision', 'revision is required')
      const checked: any = validateLayout(payload.layout)
      if (!checked.ok) failFrom(checked.error)
      const result: any = layout.save(payload.revision, payload.layout)
      return result.conflict === true
        ? { conflict: true, layout: result.layout, revision: result.layout.revision }
        : { conflict: false, layout: result.layout, revision: result.layout.revision }
    })
  }

  function checkCardMetrics(card: any, ctx: any) {
    const allowed = new Set(ctx.defs.map((def: any) => def.id))
    const unknown = metricIdsOf(card).filter(id => !allowed.has(id))
    if (unknown.length > 0) {
      fail('unknown-metadata', 'rows', `unknown metadata id: ${[...new Set(unknown)].join(', ')}`)
    }
  }

  function newCardId(existing: any[]) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const id = `c${randomBytes(5).toString('hex')}`
      if (!existing.some(card => card.id === id)) return id
    }
    fail('internal', 'card.id', 'could not allocate a unique card id')
  }

  function fillCardDefaults(card: any) {
    const next: any = { ...card }
    if (next.label === undefined) next.label = null
    if (typeof next.label === 'string') next.label = next.label.trim() === '' ? null : next.label.trim()
    if (next.zone === undefined) {
      next.zone = next.anchor?.kind === 'floating' && typeof next.anchor.zone === 'string' ? next.anchor.zone : 'top-right'
    }
    if (next.width === undefined) next.width = { unit: 'auto', value: 240 }
    if (next.height === undefined) next.height = { unit: 'auto', value: 96 }
    if (next.align === undefined) next.align = { horizontal: 'left', vertical: 'top' }
    if (next.colors === undefined) next.colors = { background: '', text: '' }
    if (next.bare === undefined) next.bare = false
    if (next.compact === undefined) next.compact = false
    if (next.hidden === undefined) next.hidden = false
    if (next.anchor === undefined) next.anchor = { kind: 'floating', zone: 'top-right' }
    return next
  }

  async function writeCard(mutator: (current: any) => any) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = layout.load()
      const next = mutator(current)
      const checked: any = validateLayout(next)
      if (!checked.ok) failFrom(checked.error)
      const result: any = layout.save(current.revision, next)
      if (result.conflict !== true) return result.layout
    }
    fail('conflict', 'layout', 'layout changed while writing; nothing was written')
  }

  async function createCard(payload: any) {
    return serialize(async () => {
      if (!isRecord(payload) || !isRecord(payload.card)) fail('bad-request', 'card', 'card is required')
      const locale = localeOf(payload)
      const ctx = context(locale)
      const current = layout.load()
      let card = { ...payload.card }
      if (card.id === undefined || card.id === null || card.id === '') {
        card.id = newCardId(current.cards)
      } else if (current.cards.some((entry: any) => entry.id === card.id)) {
        fail('duplicate-id', 'card.id', 'card id already exists')
      }
      card = normalizeCard(fillCardDefaults(card))
      checkCardMetrics(card, ctx)
      const saved = await writeCard(layoutState => ({
        ...layoutState,
        cards: [...layoutState.cards, card],
      }))
      return {
        card: saved.cards.find((entry: any) => entry.id === card.id),
        revision: saved.revision,
      }
    })
  }

  async function updateCard(payload: any) {
    return serialize(async () => {
      if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
      if (!isRecord(payload.card)) fail('bad-request', 'card', 'card is required')
      const locale = localeOf(payload)
      const ctx = context(locale)
      if (payload.card.id !== undefined && payload.card.id !== payload.id) {
        fail('id-mismatch', 'card.id', 'card id must match the target id')
      }
      const card = normalizeCard({ ...payload.card, id: payload.id })
      const current = layout.load()
      if (!current.cards.some((entry: any) => entry.id === payload.id)) fail('missing-id', 'id', 'card does not exist')
      checkCardMetrics(card, ctx)
      const saved = await writeCard(layoutState => ({
        ...layoutState,
        cards: layoutState.cards.map((entry: any) => entry.id === payload.id ? card : entry),
      }))
      return {
        card: saved.cards.find((entry: any) => entry.id === payload.id),
        revision: saved.revision,
      }
    })
  }

  async function deleteCard(payload: any, expectation?: any) {
    return serialize(async () => {
      if (!isRecord(payload) || typeof payload.id !== 'string') fail('bad-request', 'id', 'id is required')
      const id = payload.id
      const current = layout.load()
      const existing = current.cards.find((entry: any) => entry.id === id)
      if (existing === undefined) {
        if (expectation !== undefined) fail('conflict', 'id', 'card changed while waiting for approval; nothing was deleted')
        fail('missing-id', 'id', 'card does not exist')
      }
      if (expectation !== undefined && JSON.stringify(existing) !== JSON.stringify(expectation)) {
        fail('conflict', 'id', 'card changed while waiting for approval; nothing was deleted')
      }
      const card = clone(existing)
      const saved = await writeCard(layoutState => ({
        ...layoutState,
        cards: layoutState.cards.filter((entry: any) => entry.id !== id),
      }))
      return { removed: id, card, revision: saved.revision }
    })
  }

  function catalog(locale = 'en') {
    const ctx = context(locale)
    const layoutState = layout.load()
    return {
      catalogRevision: catalogRevisionCounter,
      platforms: ctx.catalog.map((platform: any) => ({
        id: platform.id,
        label: platform.label,
        builtin: platform.builtin === true,
        ...(platform.preset === undefined ? {} : { preset: platform.preset }),
        editable: platform.builtin !== true,
        deletable: platform.builtin !== true,
        params: publicParams(platform.params),
      })),
      metadata: ctx.defs.map((def: any) => ({
        id: def.id,
        label: def.label,
        platform: def.platform,
        display: clone(def.display),
        ...(def.refresh === undefined ? {} : { refresh: clone(def.refresh) }),
        locked: def.locked === true,
        editable: def.locked !== true,
        deletable: def.locked !== true,
      })),
      cards: layoutState.cards.map((card: any) => ({
        id: card.id,
        label: card.label ?? null,
        anchor: clone(card.anchor ?? { kind: 'floating', zone: card.zone ?? 'top-right' }),
        hidden: card.hidden === true,
        metricIds: metricIdsOf(card),
        cellCount: metricIdsOf(card).length,
      })),
      templates: templateCatalog(locale).map((template: any) => ({
        id: template.id,
        label: template.label,
        description: template.description,
        metadataCount: template.defs.length,
      })),
    }
  }

  function catalogDetail(kind: string, id: string, locale = 'en') {
    const ctx = context(locale)
    if (kind === 'platform') {
      const platform = ctx.catalog.find((entry: any) => entry.id === id)
      if (platform === undefined) fail('missing-id', 'id', 'platform does not exist')
      return { kind, item: publicPlatform(platform) }
    }
    if (kind === 'metadata') {
      const def = ctx.defs.find((entry: any) => entry.id === id)
      if (def === undefined) fail('missing-id', 'id', 'metadata does not exist')
      return { kind, item: clone(def) }
    }
    if (kind === 'card') {
      const card = layout.load().cards.find((entry: any) => entry.id === id)
      if (card === undefined) fail('missing-id', 'id', 'card does not exist')
      return { kind, item: clone(card) }
    }
    fail('bad-request', 'kind', 'kind must be platform, metadata or card')
  }

  return {
    context,
    catalogRevision: () => catalogRevisionCounter,
    definitions: async (locale = 'en') => {
      const ctx = context(locale)
      const dependencyIndex = collectScriptDependencies({ defs: store.defs, platforms: store.platforms })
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
      const platforms = await Promise.all(ctx.catalog.map(async (entry: any) => {
        const runtime = ctx.byId.get(entry.id)
        const status = runtime?.statusHook !== undefined ? await runtime.statusHook(ctx.env) : 'ready'
        return { ...entry, status }
      }))
      const scriptRuntimes = Object.fromEntries(ctx.defs.map((def: any) => [def.id, {
        ...(typeof def.script === 'string' ? { script: scriptRuntimeOf(def.script, 'value') } : {}),
        ...(typeof def.colorScript === 'string' ? { colorScript: scriptRuntimeOf(def.colorScript, 'color') } : {}),
      }]))
      return {
        platforms,
        functions: ctx.functions,
        signers: ctx.signers,
        scriptApi: scriptApiCatalog(locale),
        dependencies,
        templates: templateCatalog(locale),
        defs: ctx.defs,
        settings: store.settings,
        builtinColors: store.builtinColors ?? {},
        builtinGaugeSizes: store.builtinGaugeSizes ?? {},
        secretRefs: store.load().secretRefs,
        dataDir,
        nodeModuleDir: join(dataDir.path, 'node'),
        scriptRuntimes,
        corrupt: { metrics: store.corruptPath ?? null, layout: layout.corruptPath ?? null },
        catalogRevision: catalogRevisionCounter,
      }
    },
    catalog,
    catalogDetail,
    defineMetadata,
    updateMetadata,
    deleteMetadata,
    testMetadata,
    validateMetadataDraft: async (payload: any) => { await prepareMetadataTest(payload) },
    validateMetadataSave: async (action: 'create' | 'update', payload: any) => {
      if (action !== 'create' && action !== 'update') fail('bad-request', 'action', 'action must be create or update')
      await prepareMetadataSave(action, payload)
    },
    metadataImpact,
    platformImpact,
    platformDefine,
    platformUpdate,
    platformPreview,
    deletePlatform,
    saveLayout,
    createCard,
    updateCard,
    deleteCard,
    cardImpact: (id: string, locale = 'en') => {
      const card = layout.load().cards.find((entry: any) => entry.id === id)
      if (card === undefined) fail('missing-id', 'id', 'card does not exist')
      return { id: card.id, label: card.label ?? null, card: clone(card) }
    },
  }
}
