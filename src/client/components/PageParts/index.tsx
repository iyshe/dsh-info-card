/**
 * Page chrome shared by the panel pages: the tab bar, the status dot of a
 * metadata row and the row action menu. The interactive controls come from the
 * page component set; the wrappers keep the keyboard, ARIA and focus contracts
 * the pages rely on.
 */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button, Dropdown, Menu, Modal, Tabs, popupProps } from '../../ui/arco.tsx';
import css from './index.module.css';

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
  return <span className={css.dot} data-tone={tone} aria-hidden="true" />;
}

/**
 * Segmented tab bar over the component set's Tabs, with the tablist role,
 * roving focus and arrow-key switching the page keeps. The active tab holds
 * the page pane; the other panes stay empty so only one page body mounts.
 */
export function SegmentedTabs({
  label,
  tabs,
  value,
  onChange,
  children = null
}) {
  const hostRef = useRef(null);
  const keyboard = useRef(false);
  const keys = tabs.map(tab => tab.key);
  const step = direction => {
    keyboard.current = true;
    onChange(nextTabKey(keys, value, direction));
  };
  const onKeyDown = event => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      keyboard.current = true;
      onChange(keys[0]);
    } else if (event.key === 'End') {
      event.preventDefault();
      keyboard.current = true;
      onChange(keys[keys.length - 1]);
    }
  };
  useEffect(() => {
    const host = hostRef.current;
    if (host === null || typeof host.querySelectorAll !== 'function') return;
    const nodes = [...host.querySelectorAll('[role="tab"]')];
    const list = nodes[0]?.parentElement;
    if (list !== undefined && list !== null) {
      list.setAttribute('role', 'tablist');
      list.setAttribute('aria-label', label);
    }
    for (const node of nodes) {
      const selected = node.getAttribute('aria-selected') === 'true';
      node.tabIndex = selected ? 0 : -1;
      if (keyboard.current && selected) node.focus?.();
    }
    keyboard.current = false;
  }, [label, value, tabs.length]);
  const titles = tabs.map(tab => <span className={css.tabtitle}>{tab.label}{tab.count === undefined ? null : <span className={css.tabcount}>{tab.count}</span>}</span>);
  return <div ref={hostRef} className={css.tabbar} onKeyDown={onKeyDown}>
    <Tabs activeTab={value} onChange={onChange} type="line" headerPadding={false} destroyOnHide>
      {tabs.map((tab, index) => <Tabs.TabPane key={tab.key} title={titles[index]}>
        {tab.key === value ? children : null}
      </Tabs.TabPane>)}
    </Tabs>
  </div>;
}

/**
 * Row-level overflow menu: the component set's dropdown and menu, with the
 * Escape focus return the rows rely on. A confirming action closes the menu
 * first and asks through one confirmation dialog.
 */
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
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close(true);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const choose = item => {
    if (item === undefined) return;
    close(false);
    if (item.confirm) {
      Modal.confirm({
        title: item.confirm.title,
        content: item.confirm.content,
        okText: t('remove'),
        cancelText: t('cancel'),
        onOk: item.confirm.onOk,
        ...popupProps()
      });
      return;
    }
    item.onSelect();
  };
  return <span className={css.rowmenu}><Dropdown trigger="click" position="br" popupVisible={open} onVisibleChange={visible => setOpen(visible)} droplist={<Menu className={css.menu} onClickMenuItem={key => choose(items.find(item => item.key === key))}>{items.map(item => <Menu.Item key={item.key} className={item.confirm ? css.dangerItem : undefined}>{item.label}</Menu.Item>)}</Menu>} {...popupProps()}><Button ref={trigger} type="text" size="mini" className={css.iconbtn} aria-haspopup="menu" aria-expanded={open} aria-label={label}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.3" fill="currentColor" /><circle cx="7" cy="7" r="1.3" fill="currentColor" /><circle cx="11" cy="7" r="1.3" fill="currentColor" /></svg></Button></Dropdown></span>;
}
