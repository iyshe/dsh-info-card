/**
 * Per-card label rail: every cell label in one card takes the width of the
 * widest label in that card, so readouts and progress bars start at the same
 * point. Measurement happens off the card surface, so a scaled preview still
 * reports its unscaled layout width.
 */
import { useEffect, useState } from 'react'
import kit from '../CardKit/kit.module.css'

/** Labels never grow past the existing label cap. */
export const LABEL_RAIL_MAX = 120

/**
 * Widest measured label width, rounded up (so the widest label is never
 * truncated by sub-pixel rounding) and clamped to the label cap.
 * @param {number[]} widths
 * @param {number} [max]
 * @returns {number} 0 when nothing was measured
 */
export function labelRailWidth(widths, max = LABEL_RAIL_MAX) {
  let widest = 0
  for (const width of widths ?? []) {
    if (typeof width !== 'number' || !Number.isFinite(width) || width <= widest) continue
    widest = width
  }
  if (widest <= 0) return 0
  return Math.min(max, Math.ceil(widest))
}

let probeHost
let probeHostDocument

/** The off-screen measurement host, created once per document. */
function measureHost() {
  if (probeHost !== undefined && probeHostDocument === document && probeHost.isConnected !== false) return probeHost
  const host = document.createElement('div')
  host.setAttribute('data-label-probe-host', '')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:max-content;height:0;overflow:hidden;visibility:hidden;pointer-events:none'
  document.body.appendChild(host)
  probeHost = host
  probeHostDocument = document
  return host
}

/**
 * Natural widths of the label texts, measured with the card label typography.
 * The geometry constraints of the rendered label are lifted so the widest
 * text is measured instead of its capped box.
 * @param {string[]} labels
 * @returns {number[]}
 */
export function measureLabelWidths(labels) {
  if (typeof document === 'undefined' || document.body === undefined) return []
  const host = measureHost()
  const nodes = (labels ?? []).map(label => {
    const node = document.createElement('span')
    node.className = kit.label
    node.textContent = label
    node.style.cssText = 'position:static;display:block;width:max-content;max-width:none;min-width:0;overflow:visible;flex:none'
    host.appendChild(node)
    return node
  })
  const widths = nodes.map(node => node.getBoundingClientRect().width)
  for (const node of nodes) node.remove()
  return widths
}

/**
 * Widest label width for one card, recomputed when the resolved labels change
 * and once more when the web fonts finish loading.
 * @param {Array<string | undefined>} labels - resolved label texts, in reading order
 * @returns {number | undefined} undefined until a width is measured
 */
export function useLabelRail(labels) {
  const texts = (labels ?? []).filter(label => typeof label === 'string' && label !== '')
  const key = texts.join('\u0000')
  const [rail, setRail] = useState(undefined)
  useEffect(() => {
    if (typeof document === 'undefined' || document.body === undefined) return undefined
    let live = true
    const measure = () => {
      if (!live) return
      const width = labelRailWidth(measureLabelWidths(texts))
      setRail(previous => (previous === width ? previous : width))
    }
    measure()
    const fonts = document.fonts
    if (fonts !== undefined && fonts.ready !== undefined && typeof fonts.ready.then === 'function') {
      fonts.ready.then(measure, () => {})
    }
    return () => {
      live = false
    }
  }, [key])
  if (texts.length === 0) return undefined
  return rail
}

/** The measured rail as the card-scoped custom property, when one exists. */
export function labelRailStyle(rail) {
  return rail === undefined || rail <= 0 ? {} : { '--dsh-ip-label-width': `${rail}px` }
}
