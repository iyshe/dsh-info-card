/**
 * Host-shaped page controls shared by the panel pages: the segmented tab bar,
 * the status dot of a metadata row, and the row action menu. These replace the
 * Arco components the pages used to render, so the page keeps the host's look
 * while dialogs and forms stay on the component library.
 */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Popconfirm, popupProps } from '../../ui/arco.tsx';

/** Next tab key for an arrow-key move, wrapping at both ends. */
export function nextTabKey(keys, current, direction) {
  if (keys.length === 0) return current;
  const index = keys.indexOf(current);
  if (index === -1) return keys[0];
  return keys[(index + direction + keys.length) % keys.length];
}

/** Status dot: colour only, the row states the status in words beside it. */
export function StateDot({
  tone = 'idle'
}) {
  return <span className="dsh-ip-pg-dot" data-tone={tone} aria-hidden="true" />;
}

/** Segmented tab bar with counts, arrow-key navigation and a `tablist` role. */
export function SegmentedTabs({
  label,
  tabs,
  value,
  onChange
}) {
  const refs = useRef({});
  const keys = tabs.map(tab => tab.key);
  const select = key => {
    onChange(key);
    refs.current[key]?.focus?.();
  };
  const onKeyDown = event => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      onChange(nextTabKey(keys, value, 1));
      refs.current[nextTabKey(keys, value, 1)]?.focus?.();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onChange(nextTabKey(keys, value, -1));
      refs.current[nextTabKey(keys, value, -1)]?.focus?.();
    } else if (event.key === 'Home') {
      event.preventDefault();
      select(keys[0]);
    } else if (event.key === 'End') {
      event.preventDefault();
      select(keys[keys.length - 1]);
    }
  };
  return <div className="dsh-ip-pg-tabbar"><div className="dsh-ip-pg-tabs" role="tablist" aria-label={label}>{tabs.map(tab => <button key={tab.key} type="button" role="tab" id={`dsh-ip-tab-${tab.key}`} aria-selected={value === tab.key} aria-controls={`dsh-ip-pane-${tab.key}`} tabIndex={value === tab.key ? 0 : -1} className="dsh-ip-pg-tab" ref={node => {
      refs.current[tab.key] = node;
    }} onClick={() => onChange(tab.key)} onKeyDown={onKeyDown}>{tab.label}{tab.count === undefined ? null : <span className="dsh-ip-pg-tabcount">{tab.count}</span>}</button>)}</div></div>;
}

/** Row-level overflow menu: Edit, Remove (with its own confirmation). */
export function RowMenu({
  label,
  items,
  t
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const close = returnFocus => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus?.();
  };
  useEffect(() => {
    if (!open) return;
    const onPointer = event => {
      const target = event?.target;
      if (target?.closest?.('.dsh-ip-pg-menu') || target?.closest?.('.dsh-ip-arco')) return;
      setOpen(false);
    };
    const onKey = event => {
      if (event.key === 'Escape') close(true);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return <span className="dsh-ip-pg-rowmenu"><button type="button" className="dsh-ip-pg-iconbtn" aria-haspopup="menu" aria-expanded={open} aria-label={label} ref={trigger} onClick={() => setOpen(value => !value)}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.3" fill="currentColor" /><circle cx="7" cy="7" r="1.3" fill="currentColor" /><circle cx="11" cy="7" r="1.3" fill="currentColor" /></svg></button>{open ? <span className="dsh-ip-pg-menu" role="menu" aria-label={label}>{items.map(item => item.confirm ? <Popconfirm key={item.key} title={item.confirm.title} content={item.confirm.content} okText={t('remove')} cancelText={t('cancel')} onOk={item.confirm.onOk} {...popupProps()}><button type="button" role="menuitem" className="dsh-ip-pg-menuitem" data-danger="true">{item.label}</button></Popconfirm> : <button key={item.key} type="button" role="menuitem" className="dsh-ip-pg-menuitem" onClick={() => {
    close(false);
    item.onSelect();
  }}>{item.label}</button>)}</span> : null}</span>;
}