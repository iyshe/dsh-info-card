/** Arco token bridge and popup host, kept free of React. */
import themeCss from './arco-theme.css'

export const ARCO_SCOPE = 'dsh-ip-arco'

/** Marks a page subtree that hosts inline Arco components and needs the palette too. */
export const ARCO_SCOPE_ATTRIBUTE = 'data-info-card-arco-scope'

/**
 * Arco stores palette entries as `r,g,b` triples consumed through `rgb(...)`,
 * so these cannot be mapped with `var()` alone; they are resolved at runtime.
 * Derived steps mix the host colour toward the host surface, so a tint stays
 * readable in both themes instead of assuming a white background; hover and
 * pressed steps keep the existing mix toward white and black.
 */
const RGB_TOKENS: Record<string, { token: string; fallback?: string; mix?: string; weight?: number }> = {
  '--primary-1': { token: '--dsw-alias-brand-primary', mix: 'var(--dsw-alias-bg-base)', weight: 14 },
  '--primary-2': { token: '--dsw-alias-brand-primary', mix: 'var(--dsw-alias-bg-base)', weight: 26 },
  '--primary-3': { token: '--dsw-focus-ring-color', fallback: '--dsw-alias-state-business-primary' },
  '--primary-4': { token: '--dsw-alias-brand-primary', mix: 'var(--dsw-alias-bg-base)', weight: 62 },
  '--primary-5': { token: '--dsw-alias-brand-primary', mix: '#ffffff', weight: 78 },
  '--primary-6': { token: '--dsw-alias-brand-primary' },
  '--primary-7': { token: '--dsw-alias-brand-primary', mix: '#000000', weight: 84 },
  '--link-6': { token: '--dsw-alias-brand-primary' },
  '--danger-1': { token: '--dsw-alias-state-error-primary', mix: 'var(--dsw-alias-bg-base)', weight: 14 },
  '--danger-2': { token: '--dsw-alias-state-error-primary', mix: 'var(--dsw-alias-bg-base)', weight: 26 },
  '--danger-3': { token: '--dsw-alias-state-error-primary', mix: 'var(--dsw-alias-bg-base)', weight: 40 },
  '--danger-5': { token: '--dsw-alias-state-error-primary', mix: '#ffffff', weight: 78 },
  '--danger-6': { token: '--dsw-alias-state-error-primary' },
  '--success-1': { token: '--dsw-alias-state-success-primary', mix: 'var(--dsw-alias-bg-base)', weight: 14 },
  '--success-2': { token: '--dsw-alias-state-success-primary', mix: 'var(--dsw-alias-bg-base)', weight: 26 },
  '--success-3': { token: '--dsw-alias-state-success-primary', mix: 'var(--dsw-alias-bg-base)', weight: 40 },
  '--success-6': { token: '--dsw-alias-state-success-primary' },
  '--warning-1': { token: '--dsw-alias-state-warn-primary', mix: 'var(--dsw-alias-bg-base)', weight: 14 },
  '--warning-2': { token: '--dsw-alias-state-warn-primary', mix: 'var(--dsw-alias-bg-base)', weight: 26 },
  '--warning-3': { token: '--dsw-alias-state-warn-primary', mix: 'var(--dsw-alias-bg-base)', weight: 40 },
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

/** Push the current host palette onto one Arco scope element. */
export function applyArcoTokens(target: HTMLElement): void {
  for (const [arcoVariable, source] of Object.entries(RGB_TOKENS)) {
    const raw = readToken(source.token) || (source.fallback === undefined ? '' : readToken(source.fallback))
    const value = raw === '' ? '' : source.mix === undefined ? raw : `color-mix(in srgb, ${raw} ${source.weight ?? 80}%, ${source.mix})`
    const triple = resolveRgbTriple(value)
    if (triple === undefined) target.style.removeProperty(arcoVariable)
    else target.style.setProperty(arcoVariable, triple)
  }
}

/** Page subtrees that render inline Arco components and need the same palette. */
const scopes = new Set<HTMLElement>()

/**
 * Register one page subtree for palette updates. The caller applies the
 * returned cleanup on unmount; the class and the attribute are added by the
 * component itself so the scoped stylesheet is active before tokens land.
 * @param {HTMLElement} element
 * @returns {() => void}
 */
export function registerArcoScope(element: HTMLElement): () => void {
  scopes.add(element)
  applyArcoTokens(element)
  return () => {
    scopes.delete(element)
  }
}

/** Every element that carries Arco components: the popup host and the page scopes. */
function scopeTargets(): HTMLElement[] {
  return [arcoPortalHost(), ...scopes]
}

/**
 * Inject the bridge stylesheet once and keep the palette in step with the
 * host theme, which may change while the plugin stays mounted.
 */
export function injectArcoTheme(ctx: any, pluginName = '@rookie123456/dsh-info-card'): void {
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
    const refresh = () => {
      for (const target of scopeTargets()) applyArcoTokens(target)
    }
    refresh()
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(refresh)
      : undefined
    // The page subtree is mounted after this effect runs, and a theme switch
    // changes the host attributes; both paths go through the same refresh.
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
