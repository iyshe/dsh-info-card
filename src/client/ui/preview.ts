/** Synthetic metric used by the metric editor preview. */

export function previewMetric(draft) {
  const kind = draft.format?.kind ?? 'text'
  const text = kind === 'percent' ? '62%'
    : kind === 'currency' ? '¥12.34'
      : kind === 'tokens' ? '1.2K'
        : kind === 'credits' ? '1,024'
          : kind === 'boolean' ? 'on'
            : 'text'
  return {
    id: 'preview', label: draft.label || 'preview', status: 'ok', kind, text,
    percent: 62, value: 62, limit: 100, display: draft.display, format: draft.format,
    fetchedAt: Date.now(),
  }
}
