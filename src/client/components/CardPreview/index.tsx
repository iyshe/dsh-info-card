/** Read-only card rendering shared by the editor preview and the cards grid. */
import * as React from 'react';
import { cardCustomStyle, cardSizeStyle } from '../style.ts';
export function CardPreview({
  card,
  metrics,
  emptyHint
}) {
  const ids = card.metrics ?? [];
  const pill = card.layout === 'inline' || ids.length === 1;
  const size = cardSizeStyle(card, {
    pill
  });
  const labelOf = index => metrics?.[index]?.label ?? ids[index];
  const textOf = index => metrics?.[index]?.text ?? '—';
  return <div className="dsh-ip-card dsh-ip-cardpreview" data-pill={pill ? 'true' : 'false'} data-fixed-height={size.height !== undefined ? 'true' : 'false'} style={{
    pointerEvents: 'none',
    cursor: 'default',
    ...size,
    ...cardCustomStyle(card)
  }}>{ids.length === 0 ? <span className="dsh-ip-hint">{emptyHint}</span> : card.layout === 'inline' ? <span className="dsh-ip-inline">{ids.map((id, index) => <React.Fragment key={id}>{index > 0 ? <span className="dsh-ip-sep">·</span> : null}<span className="dsh-ip-label">{labelOf(index)}</span><span className="dsh-ip-value">{textOf(index)}</span></React.Fragment>)}</span> : ids.map((id, index) => <span key={id} className="dsh-ip-row"><span className="dsh-ip-label">{labelOf(index)}</span><span className="dsh-ip-value">{textOf(index)}</span></span>)}</div>;
}