/** Metric value renderer, one cell and one row of cells. */
import * as React from 'react';
import { barPercentText, valueColor } from '../../app/format.ts';
import { cellLabelText } from '../../app/cards.ts';
import { errorLabel, reasonLabel } from '../../app/i18n.ts';
import { Progress } from '../../ui/arco.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

function liveText(live, now) {
  const date = new Date(now);
  if (live === 'date') return date.toLocaleDateString();
  if (live === 'weekday') return date.toLocaleDateString(undefined, { weekday: 'long' });
  if (live === 'time') return date.toLocaleTimeString([], { hour12: false });
  return '';
}

export function MetricValue({
  metric,
  inline,
  t,
  now,
}: any) {
  if (metric === undefined) return <span className={css.muted}>{t('invalidMetric')}</span>;
  if (metric.status === 'loading') return <span className={css.muted}>…</span>;
  if (metric.status === 'unconfigured') {
    return <span className={kit.inline}><span className={css.muted} title={metric.reason ?? ''}>{reasonLabel(t, metric.reason)}</span></span>;
  }
  if (metric.status === 'error') {
    return <span className={css.muted} title={metric.error?.message ?? ''}>{errorLabel(t, metric.error?.code)}</span>;
  }
  const staleDot = metric.stale === true ? <span className={kit.dot} title={metric.error?.message ?? t('stale')}></span> : null;
  const displayType = metric.display?.type ?? 'text';
  if (metric.live !== undefined) {
    return <span className={kit.inline}><span className={kit.value} data-live={metric.live}>{liveText(metric.live, now)}</span>{staleDot}</span>;
  }
  const color = valueColor(metric.color, displayType);
  if (displayType === 'bar') {
    const ratio = typeof metric.value === 'number' && Number.isFinite(metric.value) ? Math.max(0, Math.min(1, metric.value)) : 0;
    const percentText = barPercentText(metric.value);
    return <span className={kit.inline} data-bar-readout=""><Progress className={css.bar} percent={ratio * 100} showText={false} strokeWidth={4} color={color ?? 'var(--dsw-alias-brand-primary)'} trailColor="var(--dsw-alias-border-l2)" />{percentText === '' ? null : <span className={css.barText} style={color === undefined ? undefined : { color }}>{percentText}</span>}{staleDot}</span>;
  }
  if (displayType === 'switch') {
    const checked = metric.value === true;
    return <span className={css.switch} role="switch" aria-checked={checked} aria-disabled="true" aria-readonly="true" tabIndex={0} title={t('readOnly')} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
      }
    }} style={{
      cursor: 'default',
      ...(color === undefined ? {} : { '--switch-color': color } as any),
    }}><i></i><span className={kit.sr}>{t('readOnly')}</span></span>;
  }
  const text = typeof metric.value === 'string' ? metric.value : '';
  if (displayType === 'badge') {
    return <span className={css.badge} style={color === undefined ? undefined : { color }}>{text}{staleDot}</span>;
  }
  return <span className={kit.inline}><span className={kit.value} data-kind={displayType} style={color === undefined ? undefined : { color }}>{text}</span>{staleDot}</span>;
}

/** One cell: the label sits left, the readout right, even when a row shares several cells. */
export function MetricCell({
  cell,
  metric,
  prefix,
  t,
  now,
}: any) {
  return <span className={kit.cell} data-cell-layout={cell?.contentLayout === 'stacked' ? 'stacked' : undefined}><span className={kit.label} title={prefix}>{prefix}</span><MetricValue metric={metric} inline={false} t={t} now={now} /></span>;
}

/** One row of cells; cells in the same row share the available width equally. */
export function CellRow({
  cells,
  metrics,
  card,
  t,
  now,
  rowIndex = 0,
}: any) {
  return <span className={kit.rowgrid} data-cells={cells.length}>{cells.map((cell, index) => {
    const metric = metrics[index];
    const prefix = cellLabelText(cell, metric);
    return <MetricCell key={`${rowIndex}:${index}`} cell={cell} metric={metric} prefix={prefix} t={t} now={now} />;
  })}</span>;
}
