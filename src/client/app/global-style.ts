/** Inject the plugin-wide stylesheet once, with DSH style ownership tags. */
import globalCss from './global.css'

export function injectGlobalStyle(ctx: any, pluginName = '@local/dsh-info-card'): void {
  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function' || document.head === undefined) {
      return () => {}
    }
    const tagId = `${pluginName}/app/global.css`
    if (document.querySelector(`style[data-plugin-css="${tagId}"]`) !== null) return () => {}
    const tag = document.createElement('style')
    tag.dataset.plugin = pluginName
    tag.dataset.pluginCss = tagId
    tag.textContent = globalCss
    document.head.appendChild(tag)
    return () => tag.remove()
  }, 'info-card: global styles')
}