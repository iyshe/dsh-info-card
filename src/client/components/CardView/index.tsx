/** One card: menu, drag affordances and metric rows. */
import * as React from 'react';
import { useState } from 'react';
import { MetricRow } from '../Metric/index.tsx';
import { ALIGN_X, cardCustomStyle, cardSizeStyle } from '../style.ts';
export function CardView({
  card,
  metrics,
  store,
  t,
  now,
  index,
  count,
  zone,
  compact = false,
  stretchWidth = false,
  onMove,
  onDelete,
  onEdit,
  onDragStart,
  cardRef
}: any) {
  const [menuOpen, setMenuOpen] = useState(false);
  const single = metrics.length === 1 ? metrics[0] : undefined;
  const singleLink = single !== undefined && single.status === 'link' && single.link?.url;
  const label = card.label ?? metrics[0]?.label ?? t('details');
  const pill = compact || card.layout === 'inline' || metrics.length === 1;
  const size = cardSizeStyle(card, {
    pill
  });
  const fixedHeight = size.height !== undefined;
  const rootStyle: any = {};
  if (size.width !== undefined) {
    rootStyle.width = stretchWidth ? '100%' : size.width;
    rootStyle.maxWidth = 'none';
    rootStyle.minWidth = 0;
  }
  if (size.height !== undefined) rootStyle.height = size.height;
  if (card.align?.horizontal !== undefined) rootStyle.alignSelf = ALIGN_X[card.align.horizontal];
  Object.assign(rootStyle, cardCustomStyle(card));
  const open = event => {
    if (singleLink) window.open(single.link.url, '_blank', 'noopener,noreferrer');
  };
  return <div ref={cardRef} className="dsh-ip-card" data-pill={pill ? 'true' : 'false'} data-compact={compact ? 'true' : 'false'} data-fixed-height={fixedHeight ? 'true' : 'false'} data-info-card={card.id} style={rootStyle} role="group" aria-label={`${label} ${t('details')}`} tabIndex={0} onClick={(event: any) => {
    if (store.shouldIgnoreClick?.()) return;
    if (event.target.closest?.('.dsh-ip-handle,.dsh-ip-more,.dsh-ip-menu,.dsh-ip-link')) return;
    open(event);
  }} onPointerDown={(event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target.closest?.('.dsh-ip-more, .dsh-ip-menu, .dsh-ip-link, a, input, select, textarea')) return;
    onDragStart(event, card, index);
  }} onKeyDown={event => {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      onMove(card.id, event.key === 'ArrowUp' ? -1 : 1);
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (event.target === event.currentTarget) {
        event.preventDefault();
        open(event);
      }
    }
    if (event.key === 'Escape' && menuOpen) {
      event.stopPropagation();
      setMenuOpen(false);
    }
  }}><button type="button" className="dsh-ip-handle" title={t('drag')} aria-label={`${t('drag')} ${label}`} onKeyDown={event => event.stopPropagation()}>⋮⋮</button><button type="button" className="dsh-ip-more" aria-label={t('details')} onClick={event => {
      event.stopPropagation();
      setMenuOpen(value => !value);
    }}>⋯</button>{menuOpen ? <div className="dsh-ip-menu" onPointerDown={event => event.stopPropagation()}><button type="button" onClick={() => {
        setMenuOpen(false);
        onMove(card.id, -1);
      }} disabled={index === 0}>{`↑ ${t('moveUp')}`}</button><button type="button" onClick={() => {
        setMenuOpen(false);
        onMove(card.id, 1);
      }} disabled={index === count - 1}>{`↓ ${t('moveDown')}`}</button><button type="button" onClick={() => {
        setMenuOpen(false);
        onEdit();
      }}>{t('edit')}</button><button type="button" onClick={() => {
        setMenuOpen(false);
        onDelete(card.id);
      }}>{t('remove')}</button></div> : null}{card.layout === 'inline' || compact ? <span className="dsh-ip-inline">{metrics.map((metric, metricIndex) => <MetricRow key={card.metrics[metricIndex] ?? metricIndex} metric={metric} card={card} inline index={metricIndex} metricsLength={metrics.length} t={t} now={now} />)}</span> : metrics.map((metric, metricIndex) => <MetricRow key={card.metrics[metricIndex] ?? metricIndex} metric={metric} card={card} inline={false} index={metricIndex} metricsLength={metrics.length} t={t} now={now} />)}</div>;
}
