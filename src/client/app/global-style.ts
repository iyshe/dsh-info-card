/** Inject the public token layer once, with DSH style ownership tags. */
import globalCss from './global.css'
import { PLACEMENT_TOKENS } from './placement-presets.ts'

export function injectGlobalStyle(ctx: any, pluginName = '@rookie123456/dsh-info-card'): void {
  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function' || document.head === undefined) {
      return () => {}
    }
    const tagId = `${pluginName}/app/global.css`
    if (document.querySelector(`style[data-plugin-css="${tagId}"]`) !== null) return () => {}
    const tag = document.createElement('style')
    tag.dataset.plugin = pluginName
    tag.dataset.pluginCss = tagId
    tag.textContent = `${globalCss}\n:root{--dsh-ip-chip-min-height:${PLACEMENT_TOKENS.chipMinHeight}px}`
    document.head.appendChild(tag)
    return () => tag.remove()
  }, 'info-card: global styles')
}
