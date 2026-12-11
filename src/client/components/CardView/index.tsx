/** One card: menu, drag affordances and metric rows. */
import * as React from 'react';
import { useState } from 'react';
import { MetricRow } from '../Metric/index.tsx';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardCustomStyle } from '../style.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
export function CardView({
  card,
  metrics,
  store,
  t,
  now,
  index,
  count,
  box,
  fillParentWidth = false,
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
  const resolved = box ?? resolveCardBox(card, presetFor(undefined));
  const rootStyle: any = {};
  if (resolved.width !== undefined) {
    rootStyle.width = fillParentWidth ? '100%' : resolved.width;
    if (resolved.explicitWidth) rootStyle.maxWidth = 'none';
  }
  if (resolved.height !== undefined) rootStyle.height = resolved.height;
  Object.assign(rootStyle, resolved.align);
  Object.assign(rootStyle, cardCustomStyle(card));
  const open = event => {
    if (singleLink) window.open(single.link.url, '_blank', 'noopener,noreferrer');
  };
  return <div ref={cardRef} className={kit.card} data-shape={resolved.shape} data-explicit-width={resolved.explicitWidth ? 'true' : undefined} data-explicit-height={resolved.explicitHeight ? 'true' : undefined} data-info-card={card.id} style={rootStyle} role="group" aria-label={`${label} ${t('details')}`} tabIndex={0} onClick={(event: any) => {
    if (store.shouldIgnoreClick?.()) return;
    if (event.target.closest?.('[data-card-control]')) return;
    open(event);
  }} onPointerDown={(event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target.closest?.('[data-card-control], a, input, select, textarea')) return;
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
  }}><button type="button" className={kit.handle} title={t('drag')} aria-label={`${t('drag')} ${label}`} data-card-control="" onKeyDown={event => event.stopPropagation()}>⋮⋮</button><button type="button" className={kit.more} aria-label={t('details')} data-card-control="" onClick={event => {
      event.stopPropagation();
      setMenuOpen(value => !value);
    }}>⋯</button>{menuOpen ? <div className={css.menu} data-card-control="" onPointerDown={event => event.stopPropagation()}><button type="button" onClick={() => {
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
      }}>{t('remove')}</button></div> : null}{resolved.shape !== 'rows' ? <span className={kit.inline}>{metrics.map((metric, metricIndex) => <MetricRow key={card.metrics[metricIndex] ?? metricIndex} metric={metric} card={card} inline index={metricIndex} metricsLength={metrics.length} t={t} now={now} />)}</span> : metrics.map((metric, metricIndex) => <MetricRow key={card.metrics[metricIndex] ?? metricIndex} metric={metric} card={card} inline={false} index={metricIndex} metricsLength={metrics.length} t={t} now={now} />)}</div>;
}