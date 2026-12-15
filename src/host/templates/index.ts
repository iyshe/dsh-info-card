/** Built-in platform templates and their localization/materialization helpers. */
import wttrTemplate from './wttr.json' with { type: 'json' }
import arkTemplate from './ark.json' with { type: 'json' }
import { secretRefForParam } from '../core/credential.ts'

const RAW_TEMPLATES = [wttrTemplate, arkTemplate]

function localeKey(locale) {
  return String(locale ?? '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

/** @param {any} value @param {string} [locale] */
export function localizeTemplateText(value, locale = 'en') {
  if (typeof value === 'string') return value
  if (value === null || typeof value !== 'object') return ''
  return value[localeKey(locale)] ?? value.en ?? value.zh ?? ''
}

/** @param {string} id @returns {Record<string, any> | undefined} */
export function getTemplate(id) {
  return RAW_TEMPLATES.find(template => template.id === id)
}

/** @param {string} [locale] */
export function templateCatalog(locale = 'en') {
  return RAW_TEMPLATES.map(template => ({
    id: template.id,
    label: localizeTemplateText(template.label, locale) || template.id,
    description: localizeTemplateText(template.description, locale),
    platform: {
      id: template.platform.id,
      label: localizeTemplateText(template.platform.label, locale) || template.id,
      params: template.platform.params.map(param => ({
        key: param.key,
        label: localizeTemplateText(param.label, locale) || param.key,
        type: param.type,
        value: param.type === 'secret' ? undefined : param.value,
        options: param.options,
        env: param.env,
        expression: param.expression,
        help: param.help === undefined ? undefined : localizeTemplateText(param.help, locale),
      })),
    },
    defs: template.defs.map(def => ({
      id: def.id,
      label: localizeTemplateText(def.label, locale) || def.id,
    })),
  }))
}

/** @param {Record<string, any>} template @param {string} locale */
function localizedParams(template, locale) {
  return template.platform.params.map(param => {
    const next = { ...param, label: localizeTemplateText(param.label, locale) || param.key }
    if (param.help !== undefined) next.help = localizeTemplateText(param.help, locale)
    delete next.ref
    delete next.editable
    return next
  })
}

/** Suggested platform id, localized label and params, with valid per-platform secret refs. */
export function templatePlatform(id, locale = 'en') {
  const template = getTemplate(id)
  if (template === undefined) return undefined
  const platformId = template.platform.id
  return {
    id: platformId,
    label: localizeTemplateText(template.platform.label, locale) || template.id,
    params: localizedParams(template, locale).map(param => param.type === 'secret'
      ? { ...param, ref: secretRefForParam(platformId, param.key) }
      : param),
  }
}

/**
 * Rewrite self-references (`$suggested.param`) to the final platform id.
 * Only expression strings are rewritten; request templates are host-relative.
 * @param {string} expression @param {string} fromId @param {string} toId
 */
export function rewriteTemplateRefs(expression, fromId, toId) {
  if (typeof expression !== 'string' || fromId === toId || fromId === '') return expression
  return expression.split(`$${fromId}.`).join(`$${toId}.`)
}

function uniqueDefId(base, used) {
  if (!used.has(base)) return base
  for (let index = 2; ; index += 1) {
    const suffix = `-${index}`
    const candidate = `${String(base).slice(0, 32 - suffix.length)}${suffix}`
    if (!used.has(candidate)) return candidate
  }
}

/**
 * Materialize metadata definitions from a template. `usedIds` enables
 * collision-free ids for user-created instances; leave it undefined for the
 * original template ids used by legacy migration helpers.
 * @param {string} templateId @param {string} platformId @param {string} locale
 * @param {Iterable<string>} [usedIds]
 */
export function materializeDefsFromTemplate(template, platformId, locale = 'en', usedIds = undefined) {
  const suggestedId = template.platform.id
  const used = usedIds === undefined ? undefined : new Set(usedIds)
  return template.defs.map(source => {
    const def = JSON.parse(JSON.stringify(source))
    def.platform = platformId
    def.label = localizeTemplateText(source.label, locale) || source.id
    if (def.value?.kind === 'expression') {
      def.value.expression = rewriteTemplateRefs(def.value.expression, suggestedId, platformId)
    }
    delete def.locked
    if (used !== undefined) {
      def.id = uniqueDefId(source.id, used)
      used.add(def.id)
    }
    return def
  })
}

export function materializeTemplateDefs(templateId, platformId, locale = 'en', usedIds = undefined) {
  const template = getTemplate(templateId)
  if (template === undefined) return []
  return materializeDefsFromTemplate(template, platformId, locale, usedIds)
}

/**
 * Validate a submitted platform against a template and overlay the editable
 * labels/values on the template's fixed schema. Secret refs are regenerated per
 * instance; key names and types must match.
 * @param {Record<string, any>} template @param {Record<string, any>} submitted @param {string} locale
 */
export function prepareTemplatePlatform(template, submitted, locale = 'en') {
  const params = Array.isArray(submitted?.params) ? submitted.params : []
  const baseParams = localizedParams(template, locale)
  const fail = (field, message) => ({ ok: false, error: { code: 'template-mismatch', field, message } })
  if (params.length !== baseParams.length) return fail('platform.params', 'platform parameters must match the template')
  for (const base of baseParams) {
    const actual = params.find(param => param?.key === base.key)
    if (actual === undefined) return fail(`params.${base.key}`, 'platform parameters must match the template')
    if (actual.type !== base.type) return fail(`params.${base.key}.type`, 'platform parameter types must match the template')
  }
  const finalId = typeof submitted?.id === 'string' ? submitted.id : ''
  const suggestedId = template.platform.id
  const nextParams = baseParams.map(base => {
    const actual = params.find(param => param?.key === base.key)
    const label = typeof actual?.label === 'string' && actual.label.trim() !== '' ? actual.label.trim() : base.label
    const next: any = { key: base.key, label, type: base.type }
    if (base.help !== undefined) next.help = base.help
    if (base.type === 'text' || base.type === 'boolean') {
      next.value = actual?.value !== undefined ? actual.value : base.value
    } else if (base.type === 'select') {
      next.options = Array.isArray(actual?.options) ? actual.options : base.options
      next.value = actual?.value !== undefined ? actual.value : base.value
    } else if (base.type === 'secret') {
      next.ref = secretRefForParam(finalId, base.key)
    } else if (base.type === 'env') {
      next.env = typeof actual?.env === 'string' && actual.env.trim() !== '' ? actual.env.trim() : base.env
    } else if (base.type === 'expression') {
      const expression = typeof actual?.expression === 'string' && actual.expression.trim() !== ''
        ? actual.expression
        : base.expression
      next.expression = rewriteTemplateRefs(expression, suggestedId, finalId)
    }
    return next
  })
  return {
    ok: true,
    platform: {
      id: submitted?.id,
      label: submitted?.label,
      params: nextParams,
    },
  }
}
