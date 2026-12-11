/** Read-only card rendering shared by the editor preview and the cards grid. */
import * as React from 'react';
import { PLACEMENT_TOKENS, presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardCustomStyle } from '../style.ts';
export function CardPreview({
  card,
  metrics,
  emptyHint,
  preset,
  referenceWidth = PLACEMENT_TOKENS.previewWidth
}) {
  const ids = card.metrics ?? [];
  const resolved = resolveCardBox(card, preset ?? presetFor(undefined), {
    referenceWidth,
    single: true
  });
  const labelOf = index => metrics?.[index]?.label ?? ids[index];
  const textOf = index => metrics?.[index]?.text ?? '—';
  return <div className="dsh-ip-card dsh-ip-cardpreview" data-shape={resolved.shape} data-explicit-width={resolved.explicitWidth ? 'true' : undefined} data-explicit-height={resolved.explicitHeight ? 'true' : undefined} style={{
    pointerEvents: 'none',
    cursor: 'default',
    ...(resolved.width === undefined ? {} : {
      width: resolved.width
    }),
    ...(resolved.height === undefined ? {} : {
      height: resolved.height
    }),
    ...cardCustomStyle(card)
  }}>{ids.length === 0 ? <span className="dsh-ip-hint">{emptyHint}</span> : resolved.shape !== 'rows' ? <span className="dsh-ip-inline">{ids.map((id, index) => <React.Fragment key={id}>{index > 0 ? <span className="dsh-ip-sep">·</span> : null}<span className="dsh-ip-label">{labelOf(index)}</span><span className="dsh-ip-value">{textOf(index)}</span></React.Fragment>)}</span> : ids.map((id, index) => <span key={id} className="dsh-ip-row"><span className="dsh-ip-label">{labelOf(index)}</span><span className="dsh-ip-value">{textOf(index)}</span></span>)}</div>;
}