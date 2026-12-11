/** Arco token bridge and popup host, kept free of React. */
import themeCss from './arco-theme.css'

export const ARCO_SCOPE = 'dsh-ip-arco'

/**
 * Arco stores palette entries as `r,g,b` triples consumed through `rgb(...)`,
 * so these cannot be mapped with `var()` alone; they are resolved at runtime.
 * The 5/7 steps are derived from the host brand colour so hover and pressed
 * states stay visible instead of collapsing onto the base colour.
 */
const RGB_TOKENS: Record<string, { token: string; mix?: string; weight?: number }> = {
  '--primary-5': { token: '--dsw-alias-brand-primary', mix: '#ffffff', weight: 78 },
  '--primary-6': { token: '--dsw-alias-brand-primary' },
  '--primary-7': { token: '--dsw-alias-brand-primary', mix: '#000000', weight: 84 },
  '--link-6': { token: '--dsw-alias-brand-primary' },
  '--danger-5': { token: '--dsw-alias-state-error-primary', mix: '#ffffff', weight: 78 },
  '--danger-6': { token: '--dsw-alias-state-error-primary' },
  '--success-6': { token: '--dsw-alias-state-success-primary' },
  '--warning-6': { token: '--dsw-alias-state-warn-primary' },
}

let portalHost: HTMLElement | undefined

/** Single host element that every Arco popup mounts into. */
export function arcoPortalHost(): HTMLElement {
  if (portalHost !== undefined && portalHost.isConnected !== false) return portalHost
  const element = document.createElement('div')
  element.className = `${ARCO_SCOPE} ${ARCO_SCOPE}-portal`
  element.setAttribute('data-info-card-arco', '')
  document.body.appendChild(element)
  portalHost = element
  return element
}

function readToken(name: string): string {
  if (typeof getComputedStyle !== 'function') return ''
  const targets = [document.documentElement, document.body]
  for (const target of targets) {
    if (target === null || target === undefined) continue
    const value = getComputedStyle(target).getPropertyValue(name).trim()
    if (value !== '') return value
  }
  return ''
}

/** Resolve a CSS colour to an `r,g,b` triple; undefined when it cannot be read. */
export function resolveRgbTriple(value: string): string | undefined {
  if (value === '' || typeof document === 'undefined' || typeof getComputedStyle !== 'function') return undefined
  const probe = document.createElement('span')
  probe.style.display = 'none'
  probe.style.color = value
  document.body.appendChild(probe)
  const resolved = getComputedStyle(probe).color
  probe.remove()
  if (!/^rgba?\(/i.test(resolved)) return undefined
  const numbers = resolved.match(/\d+(?:\.\d+)?/g)
  if (numbers === null || numbers.length < 3) return undefined
  return `${Math.round(Number(numbers[0]))},${Math.round(Number(numbers[1]))},${Math.round(Number(numbers[2]))}`
}

/** Push the current host palette onto the Arco scope element. */
export function applyArcoTokens(target: HTMLElement): void {
  for (const [arcoVariable, source] of Object.entries(RGB_TOKENS)) {
    const raw = readToken(source.token)
    const value = raw === '' ? '' : source.mix === undefined ? raw : `color-mix(in srgb, ${raw} ${source.weight ?? 80}%, ${source.mix})`
    const triple = resolveRgbTriple(value)
    if (triple === undefined) target.style.removeProperty(arcoVariable)
    else target.style.setProperty(arcoVariable, triple)
  }
}

/**
 * Inject the bridge stylesheet once and keep the palette in step with the
 * host theme, which may change while the plugin stays mounted.
 */
export function injectArcoTheme(ctx: any, pluginName = '@local/dsh-info-card'): void {
  ctx.effect(() => {
    if (typeof document === 'undefined' || document.head === undefined) return () => {}
    const tagId = `${pluginName}/app/arco-theme.css`
    const existing = document.querySelector(`style[data-plugin-css="${tagId}"]`)
    let tag = existing as HTMLStyleElement | null
    if (tag === null) {
      tag = document.createElement('style')
      tag.dataset.plugin = pluginName
      tag.dataset.pluginCss = tagId
      tag.textContent = themeCss
      document.head.appendChild(tag)
    }
    const portal = arcoPortalHost()
    applyArcoTokens(portal)
    const refresh = () => applyArcoTokens(portal)
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(refresh)
      : undefined
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'arco-theme'],
    })
    return () => {
      observer?.disconnect()
      if (existing === null) tag?.remove()
      if (portalHost === portal) {
        portal.remove()
        portalHost = undefined
      }
    }
  }, 'info-card: arco theme')
}