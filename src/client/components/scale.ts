/** Geometry for the cards grid: fit a 1:1 preview into a tile. */

/**
 * Scale a card preview down so it fits the tile, never up.
 * @param previewWidth - natural layout width of the preview, in pixels
 * @param previewHeight - natural layout height of the preview, in pixels
 * @param availableWidth - usable width of the tile, in pixels
 * @returns the scale factor and the height the tile must reserve for it
 */
export function previewScale(previewWidth: number, previewHeight: number, availableWidth: number) {
  if (!Number.isFinite(previewWidth) || previewWidth <= 0 || !Number.isFinite(availableWidth) || availableWidth <= 0) {
    return { scale: 1, height: Number.isFinite(previewHeight) ? previewHeight : 0 }
  }
  const scale = Math.min(1, availableWidth / previewWidth)
  return { scale, height: (Number.isFinite(previewHeight) ? previewHeight : 0) * scale }
}

/** Human label for a card size, e.g. `320px × 96px`. */
export function sizeLabel(card: any, autoLabel: string) {
  const width = card?.width
  const height = card?.height
  const widthText = width === undefined || width.unit === 'auto'
    ? autoLabel
    : width.unit === 'px' ? `${width.value}px` : `${width.value}%`
  const heightText = height === undefined || height.unit === 'auto'
    ? autoLabel
    : `${height.value}px`
  return `${widthText} × ${heightText}`
}