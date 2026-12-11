/** Metric value renderer and one label/value row. */
import * as React from 'react';
import { countdown, remainingText, toneFor } from '../../app/format.ts';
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
    return <span className="dsh-ip-muted">{t('invalidMetric')}</span>;
  }
  if (metric.status === 'loading') return <span className="dsh-ip-muted">…</span>;
  if (metric.status === 'unconfigured') {
    return <span className="dsh-ip-muted" title={metric.reason ?? ''}>{t('unconfigured')}</span>;
  }
  if (metric.status === 'error') {
    return <span className="dsh-ip-muted" title={metric.error?.message ?? ''}>{t('unavailable')}</span>;
  }
  if (metric.status === 'link') {
    const url = metric.link?.url;
    return <a className="dsh-ip-link" href={url} target="_blank" rel="noopener noreferrer" onClick={event => {
      if (inline) event.stopPropagation();
    }}>{`${t('usage')} ↗`}</a>;
  }
  const staleDot = metric.stale === true ? <span className="dsh-ip-dot" title={metric.error?.message ?? t('stale')}></span> : null;
  const live = metric.format?.live;
  if (live === 'time' || live === 'date' || live === 'weekday') {
    const date = new Date(now);
    const text = live === 'date' ? date.toLocaleDateString() : live === 'weekday' ? date.toLocaleDateString(undefined, {
      weekday: 'long'
    }) : date.toLocaleTimeString([], {
      hour12: false
    });
    return <span className="dsh-ip-inline"><span className="dsh-ip-value">{text}</span>{staleDot}</span>;
  }
  if (display.type === 'bar') {
    const percent = typeof metric.percent === 'number' ? metric.percent : 0;
    const tone = toneFor(percent, options, t);
    return <span className="dsh-ip-inline"><span className="dsh-ip-bar" data-inline={inline ? 'true' : 'false'} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} aria-valuetext={metric.text ?? `${Math.round(percent)}%`} title={metric.text ?? ''}><i style={{
          width: `${Math.max(0, Math.min(100, percent))}%`,
          background: tone
        }}></i></span><span className="dsh-ip-value">{metric.text ?? ''}</span>{options.showRemaining === true && remainingText(metric, t) !== undefined ? <span className="dsh-ip-muted">{`· ${remainingText(metric, t)}`}</span> : null}{options.showReset === true && countdown(metric.resetsAt, now, t) !== undefined ? <span className="dsh-ip-muted">{`· ${countdown(metric.resetsAt, now, t)}`}</span> : null}{staleDot}</span>;
  }
  if (display.type === 'badge') {
    const tone = typeof metric.percent === 'number' ? toneFor(metric.percent, options, t) : 'var(--dsw-alias-label-primary)';
    return <span className="dsh-ip-badge" style={{
      color: tone
    }}>{metric.text ?? ''}{staleDot}</span>;
  }
  if (display.type === 'switch') {
    const checked = metric.value === true;
    return <span className="dsh-ip-switch" role="switch" aria-checked={checked} aria-disabled="true" aria-readonly="true" tabIndex={0} title={t('readOnly')} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
      }
    }} style={{
      cursor: 'default'
    }}><i></i><span className="dsh-ip-sr">{t('readOnly')}</span></span>;
  }
  if (display.type !== 'text') {
    return <span className="dsh-ip-value" title={t('unknownDisplay')}>{metric.text ?? ''}</span>;
  }
  return <span className="dsh-ip-inline"><span className="dsh-ip-value">{metric.text ?? ''}</span>{staleDot}</span>;
}
export function metricPrefix(metric, index, card, metricsLength) {
  if (card?.label && metricsLength === 1) return card.label;
  if (metric === undefined) return '';
  return metric.label ?? '';
}
export function MetricRow({
  metric,
  card,
  inline,
  index,
  metricsLength,
  t,
  now
}) {
  const prefix = metricPrefix(metric, index, card, metricsLength);
  return <span className={inline ? 'dsh-ip-inline' : 'dsh-ip-row'}>{inline && index > 0 ? <span className="dsh-ip-sep">·</span> : null}{prefix === '' && !inline ? null : <span className="dsh-ip-label">{prefix}</span>}<MetricValue metric={metric} inline={inline} t={t} now={now} card={card} /></span>;
}
