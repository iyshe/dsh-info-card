/** First-run user metadata, legacy migration helpers and the default card. */
import { materializeTemplateDefs, templatePlatform } from './templates/index.ts'

/** Legacy weather platform, derived from the built-in weather template. */
export function seedWttrPlatform(locale = 'zh') {
  return templatePlatform('wttr', locale)
}

/** Legacy seven weather items, derived from the built-in weather template. */
export function seedWeatherDefs(locale = 'zh') {
  return materializeTemplateDefs('wttr', 'wttr', locale)
}

/** Ark usage items used by legacy migration helpers. */
export function seedArkDefs(locale = 'zh') {
  return materializeTemplateDefs('ark', 'ark', locale)
}

export function seedDefs() {
  return [
    {
      id: 'ds-balance',
      label: 'DeepSeek 余额',
      platform: 'dsh',
  script: 'async function (ctx) { const result = await ctx.integration.dsh.balance(true); return ctx.util.format.currency(result.value, result.currency === "USD" ? "$" : "¥") }',
      display: { type: 'text' },
    },
  ]
}

/**
 * Platform seeds used only by legacy migrations. The Ark credential reference
 * stays `IC_ARK` so older installations keep their configured secret, while
 * user-created template instances get their own per-platform references.
 */
export function seedPlatforms(locale = 'zh') {
  const ark = templatePlatform('ark', locale)
  return [
    {
      ...ark,
      params: ark.params.map(param => param.type === 'secret' ? { ...param, ref: 'IC_ARK' } : param),
    },
    templatePlatform('wttr', locale),
  ]
}

export function seedCard() {
  return {
    id: 'card-default',
    zone: 'top-right',
    label: null,
    hidden: false,
    rows: [
      { cells: [{ metric: 'sys-clock' }] },
      { cells: [{ metric: 'ds-balance' }] },
      { cells: [{ metric: 'sys-ip' }] },
    ],
  }
}
