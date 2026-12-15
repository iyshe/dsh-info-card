/** Floating detail popover anchored to a card. */
import * as React from 'react';
import { useEffect, useRef } from 'react';
import { countdown, relative } from '../../app/format.ts';
import { errorLabel, reasonLabel } from '../../app/i18n.ts';
import { cardTitle } from '../../app/cards.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
export function placement(anchor, width, maxHeight) {
  const margin = 8;
  let left = anchor.left;
  if (left + width + margin > window.innerWidth) left = Math.max(margin, anchor.right - width);
  let top = anchor.bottom + 8;
  if (top + maxHeight + margin > window.innerHeight) top = Math.max(margin, anchor.top - maxHeight - 8);
  return {
    left: Math.max(margin, left),
    top
  };
}
export function CardPopover({
  card,
  metrics,
  anchor,
  store,
  t,
  now,
  onClose,
  onEdit
}) {
  const ref = useRef(null);
  const style = placement(anchor, 300, 320);
  useEffect(() => {
    const button = ref.current?.querySelector('button');
    button?.focus();
  }, []);
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    const onDown = event => {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);
  const title = cardTitle(card) ?? metrics[0]?.label ?? t('details');
  const nav = store.navigation;
  return <div ref={ref} className={css.pop} role="dialog" aria-label={title} style={style} onPointerDown={event => event.stopPropagation()}><h4>{title}</h4>{metrics.map((metric, index) => <div className={css.prow} key={metric?.id ?? index}><span className={kit.label}>{metric?.label ?? t('invalidMetric')}</span><span style={{
        textAlign: 'right'
      }}>{metric === undefined ? t('invalidMetric') : metric.status === 'unconfigured' ? <span>{reasonLabel(t, metric.reason)}{metric.link?.url ? <a className={kit.link} href={metric.link.url} target="_blank" rel="noopener noreferrer">{` · ${t('usage')} ↗`}</a> : null}</span> : metric.status === 'error' ? errorLabel(t, metric.error?.code) : metric.status === 'link' ? <a className={kit.link} href={metric.link?.url} target="_blank" rel="noopener noreferrer">{`${t('usage')} ↗`}</a> : metric.text ?? ''}{metric?.fetchedAt ? <div className={kit.hint}>{`${t('updated')} ${relative(t, metric.fetchedAt, now)}`}</div> : null}{metric?.resetsAt !== undefined ? <div className={kit.hint}>{countdown(metric.resetsAt, now, t) ?? ''}</div> : null}</span></div>)}<div className={css.actions}><button type="button" className={kit.btn} onClick={() => {
        void store.loadSnapshot('refresh', {
          force: true
        });
      }}>{t('refreshAll')}</button>{nav ? <button type="button" className={kit.btn} onClick={() => {
        onEdit();
        onClose();
      }}>{t('settings')}</button> : null}<button type="button" className={kit.btn} onClick={onClose}>{t('close')}</button></div></div>;
}
