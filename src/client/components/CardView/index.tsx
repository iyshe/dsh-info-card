/** One card: menu, drag affordances and rows of cells. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CellRow } from '../Metric/index.tsx';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardRows, cardTitle, cellLabelText } from '../../app/cards.ts';
import { arcoPortalHost } from '../../app/arco-theme.ts';
import { Popconfirm, popupProps } from '../../ui/arco.tsx';
import { cardCustomStyle } from '../style.ts';
import { labelRailStyle, useLabelRail } from '../LabelRail/index.tsx';
import { CardTitle } from '../CardTitle/index.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
const MENU_WIDTH = 148;
const MENU_HEIGHT = 74;
function menuPosition(rect) {
  const margin = 8;
  const left = Math.max(margin, Math.min(window.innerWidth - MENU_WIDTH - margin, rect.right - MENU_WIDTH));
  const below = rect.bottom + 6;
  const top = below + MENU_HEIGHT > window.innerHeight ? Math.max(margin, rect.top - MENU_HEIGHT - 6) : below;
  return {
    left,
    top
  };
}

/** Menu surface shared by the card chrome; exported so render tests can inspect its semantics. */
export function CardMenu({
  t,
  style,
  onEdit,
  onDelete
}) {
  const ref = useRef(null);
  const items = () => [...(ref.current?.querySelectorAll('[role="menuitem"]') ?? [])];
  const step = delta => {
    const list = items();
    if (list.length === 0) return;
    const current = list.indexOf(document.activeElement);
    const next = current < 0 ? 0 : (current + delta + list.length) % list.length;
    list[next]?.focus?.();
  };
  useEffect(() => {
    ref.current?.focus?.();
  }, []);
  return <div ref={ref} className={css.menu} role="menu" aria-label={t('rowActions')} tabIndex={-1} style={{
    position: 'fixed',
    ...style
  }} data-card-menu="" data-card-control="" onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      items()[0]?.focus?.();
    } else if (event.key === 'End') {
      event.preventDefault();
      items().at(-1)?.focus?.();
    }
  }}><button type="button" role="menuitem" onClick={() => onEdit()}>{t('edit')}</button><Popconfirm title={t('deleteCardConfirm')} okText={t('remove')} cancelText={t('cancel')} onOk={() => onDelete()} {...popupProps()}><button type="button" role="menuitem" data-danger="true">{t('remove')}</button></Popconfirm></div>;
}

/** Card-level refresh trigger: the busy state and the spin/aria wiring live here. */
export function CardRefreshButton({
  busy,
  onRefresh,
  t
}: any) {
  return <button type="button" className={kit.refresh} aria-label={t('refreshCard')} title={t('refreshCard')} aria-busy={busy ? 'true' : undefined} disabled={busy} data-card-control="" data-card-refresh="" onPointerDown={event => event.stopPropagation()} onClick={event => {
    event.stopPropagation();
    void onRefresh();
  }}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M11.4 5.2A4.6 4.6 0 1 0 11.9 8.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /><path d="M11.8 2.7v3h-3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg></button>;
}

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
  sortPlaceholder = false,
  onMove,
  onDelete,
  onEdit,
  onDragStart,
  cardRef
}: any) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAt, setMenuAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const triggerRef = useRef(null);
  const rows = cardRows(card);
  const cellList = rows.flatMap(row => row.cells);
  const rail = useLabelRail(cellList.map((cell, index) => cellLabelText(cell, metrics[index])));
  const refreshable = metrics.some((metric: any) => metric !== undefined && metric.status !== 'link' && metric.format?.live === undefined);
  const single = cellList.length === 1 ? metrics[0] : undefined;
  const singleLink = single !== undefined && single.status === 'link' && single.link?.url;
  const label = cardTitle(card) ?? single?.label ?? t('details');
  const resolved = box ?? resolveCardBox(card, presetFor(undefined));
  const rootStyle: any = {};
  if (resolved.width !== undefined) {
    rootStyle.width = fillParentWidth ? '100%' : resolved.width;
    if (resolved.explicitWidth) rootStyle.maxWidth = 'none';
  }
  if (resolved.height !== undefined) rootStyle.height = resolved.height;
  Object.assign(rootStyle, resolved.align);
  Object.assign(rootStyle, cardCustomStyle(card));
  Object.assign(rootStyle, labelRailStyle(rail));
  const open = event => {
    if (singleLink) window.open(single.link.url, '_blank', 'noopener,noreferrer');
  };
  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect?.();
    if (rect === undefined || rect === null) return;
    setMenuAt(menuPosition(rect));
    setMenuOpen(true);
  };
  const closeMenu = returnFocus => {
    setMenuOpen(false);
    setMenuAt(null);
    if (returnFocus) setTimeout(() => triggerRef.current?.focus?.(), 0);
  };
  const refreshCard = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await store.refreshMetrics?.(cellList.map(cell => cell.metric).filter(id => typeof id === 'string' && id !== ''));
    } finally {
      setRefreshing(false);
    }
  };
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = event => {
      const target = event?.target;
      if (triggerRef.current?.contains?.(target)) return;
      if (target?.closest?.('[data-card-menu]') || target?.closest?.('.dsh-ip-arco')) return;
      setMenuOpen(false);
      setMenuAt(null);
    };
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeMenu(true);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [menuOpen]);
  let offset = 0;
  return <div ref={cardRef} className={kit.card} data-explicit-width={resolved.explicitWidth ? 'true' : undefined} data-explicit-height={resolved.explicitHeight ? 'true' : undefined} data-sort-placeholder={sortPlaceholder ? 'true' : undefined} data-label-rail={rail === undefined ? undefined : 'true'} data-info-card={card.id} style={rootStyle} role="group" aria-label={`${label} ${t('details')}`} tabIndex={0} onClick={(event: any) => {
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
      closeMenu(true);
    }
  }}><span className={kit.actions} data-card-control="">{refreshable ? <CardRefreshButton busy={refreshing} onRefresh={refreshCard} t={t} /> : null}<button type="button" ref={triggerRef} className={kit.more} aria-label={t('rowActions')} aria-haspopup="menu" aria-expanded={menuOpen} data-card-control="" onPointerDown={event => event.stopPropagation()} onClick={event => {
      event.stopPropagation();
      if (menuOpen) closeMenu(false);else openMenu();
    }}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.3" fill="currentColor" /><circle cx="7" cy="7" r="1.3" fill="currentColor" /><circle cx="11" cy="7" r="1.3" fill="currentColor" /></svg></button></span>{menuOpen && menuAt !== null ? createPortal(<CardMenu t={t} style={{
      left: menuAt.left,
      top: menuAt.top
    }} onEdit={() => {
      closeMenu(false);
      onEdit(triggerRef.current);
    }} onDelete={() => {
      closeMenu(false);
      onDelete(card.id);
    }} />, arcoPortalHost()) : null}<CardTitle card={card} /><div className={kit.body}><span className={kit.rows}>{rows.map((row, rowIndex) => {
      const rowMetrics = row.cells.map((_cell, cellIndex) => metrics[offset + cellIndex]);
      offset += row.cells.length;
      return <CellRow key={rowIndex} rowIndex={rowIndex} cells={row.cells} metrics={rowMetrics} card={card} t={t} now={now} />;
    })}</span></div></div>;
}
