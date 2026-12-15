/** Card document normalization: one shape in memory (rows) and a lossless legacy mapping. */

export type CellContentLayout = 'inline' | 'stacked'
export type Cell = { metric?: string, contentLayout?: CellContentLayout }

/**
 * The rows of a card in the single in-memory shape. A cell keeps its
 * `contentLayout` only when the stored value is one the renderer knows;
 * anything else falls back to the left/right default.
 * @param {any} card
 * @returns {Array<{cells: Array<Cell>}>}
 */
export function cardRows(card) {
  if (Array.isArray(card?.rows)) {
    return card.rows.map(row => ({
      cells: Array.isArray(row?.cells) ? row.cells.map(cell => {
        const next: Cell = { metric: cell?.metric }
        if (cell?.contentLayout === 'inline' || cell?.contentLayout === 'stacked') {
          next.contentLayout = cell.contentLayout
        }
        return next
      }) : [],
    }))
  }
  const metrics = Array.isArray(card?.metrics) ? card.metrics : []
  if (metrics.length === 0) return []
  if (card?.layout === 'inline') return [{ cells: metrics.map(metric => ({ metric })) }]
  return metrics.map(metric => ({ cells: [{ metric }] }))
}

/** @param {any} card */
export function cellCount(card) {
  return cardRows(card).reduce((total, row) => total + row.cells.length, 0)
}

/**
 * The card's visible title: `label` trimmed, or `null` when it is absent,
 * not a string, empty or whitespace-only.
 * @param {any} card
 * @returns {string | null}
 */
export function cardTitle(card) {
  const label = card?.label
  if (typeof label !== 'string') return null
  const title = label.trim()
  return title === '' ? null : title
}

/**
 * Copy a card into the single supported shape. Unknown fields survive; `metrics`
 * and `layout` are dropped once the rows are derived.
 * @param {any} card
 */
export function normalizeCard(card) {
  const rows = cardRows(card)
  const { metrics, layout, ...rest } = card ?? {}
  return { ...rest, rows }
}

/** Every metadata id a card references, in reading order (cells may repeat an id). */
export function metricIdsOf(card) {
  const ids = []
  for (const row of cardRows(card)) for (const cell of row.cells) ids.push(cell.metric)
  return ids
}
