/** Metric value renderer, one cell and one row of cells. */
import * as React from 'react';
import { countdown, directionColor, remainingText, toneFor } from '../../app/format.ts';
import { errorLabel, reasonLabel } from '../../app/i18n.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
export function MetricValue({
  metric,
  inline,
  t,
  now,
  card
}: any) {
  const display = metric?.display ?? {
    type: 'text'
  };
  const options = display.options ?? {};
  if (metric === undefined) {
    return <span className={css.muted}>{t('invalidMetric')}</span>;
  }
  if (metric.status === 'loading') return <span className={css.muted}>…</span>;
  if (metric.status === 'unconfigured') {
    const link = metric.link?.url;
    return <span className={kit.inline}><span className={css.muted} title={metric.reason ?? ''}>{reasonLabel(t, metric.reason)}</span>{link ? <a className={kit.link} data-card-control="" href={link} target="_blank" rel="noopener noreferrer" onClick={event => {
      if (inline) event.stopPropagation();
    }}>{`${t('usage')} ↗`}</a> : null}</span>;
  }
  if (metric.status === 'error') {
    return <span className={css.muted} title={metric.error?.message ?? ''}>{errorLabel(t, metric.error?.code)}</span>;
  }
  if (metric.status === 'link') {
    const url = metric.link?.url;
    return <a className={kit.link} data-card-control="" href={url} target="_blank" rel="noopener noreferrer" onClick={event => {
      if (inline) event.stopPropagation();
    }}>{`${t('usage')} ↗`}</a>;
  }
  const staleDot = metric.stale === true ? <span className={kit.dot} title={metric.error?.message ?? t('stale')}></span> : null;
  const direction = directionColor(metric.direction);
  const directionStyle = direction === undefined ? undefined : {
    color: direction
  };
  const live = metric.format?.live;
  if (live === 'time' || live === 'date' || live === 'weekday') {
    const date = new Date(now);
    const text = live === 'date' ? date.toLocaleDateString() : live === 'weekday' ? date.toLocaleDateString(undefined, {
      weekday: 'long'
    }) : date.toLocaleTimeString([], {
      hour12: false
    });
    return <span className={kit.inline}><span className={kit.value}>{text}</span>{staleDot}</span>;
  }
  if (display.type === 'bar') {
    const percent = typeof metric.percent === 'number' ? metric.percent : 0;
    const tone = toneFor(percent, options, t);
    return <span className={kit.inline}><span className={css.bar} data-inline={inline ? 'true' : 'false'} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} aria-valuetext={metric.text ?? `${Math.round(percent)}%`} title={metric.text ?? ''}><i style={{
          width: `${Math.max(0, Math.min(100, percent))}%`,
          background: tone
        }}></i></span><span className={kit.value}>{metric.text ?? ''}</span>{options.showRemaining === true && remainingText(metric, t) !== undefined ? <span className={css.muted}>{`· ${remainingText(metric, t)}`}</span> : null}{options.showReset === true && countdown(metric.resetsAt, now, t) !== undefined ? <span className={css.muted}>{`· ${countdown(metric.resetsAt, now, t)}`}</span> : null}{staleDot}</span>;
  }
  if (display.type === 'badge') {
    const tone = typeof metric.percent === 'number' ? toneFor(metric.percent, options, t) : 'var(--dsw-alias-label-primary)';
    return <span className={css.badge} style={{
      color: direction ?? tone
    }}>{metric.text ?? ''}{staleDot}</span>;
  }
  if (display.type === 'switch') {
    const checked = metric.value === true;
    return <span className={css.switch} role="switch" aria-checked={checked} aria-disabled="true" aria-readonly="true" tabIndex={0} title={t('readOnly')} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
      }
    }} style={{
      cursor: 'default'
    }}><i></i><span className={kit.sr}>{t('readOnly')}</span></span>;
  }
  if (display.type !== 'text') {
    return <span className={kit.value} title={t('unknownDisplay')}>{metric.text ?? ''}</span>;
  }
  return <span className={kit.inline}><span className={kit.value} data-kind={metric.kind} style={directionStyle}>{metric.text ?? ''}</span>{staleDot}</span>;
}

/** One cell: the label sits left, the readout right, even when a row shares several cells. */
export function MetricCell({
  cell,
  metric,
  prefix,
  t,
  now,
  card
}: any) {
  return <span className={kit.cell} data-cell-layout={cell?.contentLayout === 'stacked' ? 'stacked' : undefined}><span className={kit.label} title={prefix}>{prefix}</span><MetricValue metric={metric} inline={false} t={t} now={now} card={card} /></span>;
}

/** One row of cells; cells in the same row share the available width equally. */
export function CellRow({
  cells,
  metrics,
  card,
  t,
  now,
  rowIndex = 0,
  prefixOf
}: any) {
  return <span className={kit.rowgrid} data-cells={cells.length}>{cells.map((cell, index) => {
    const metric = metrics[index];
    const prefix = prefixOf?.(cell, index) ?? metric?.label ?? cell.metric;
    return <MetricCell key={`${rowIndex}:${index}`} cell={cell} metric={metric} prefix={prefix} t={t} now={now} card={card} />;
  })}</span>;
}
