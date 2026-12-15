/** Frame-level overlay that places every floating card and drag affordance. */
import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cardAnchor, CORNERS, effectiveAnchor, sanitizeLayout, SLOT_META } from '../../app/constants.ts';
import { DOCK_INSET, EDGE_ZONE, edgeDockStyle } from '../../app/docking.ts';
import { makeT } from '../../app/i18n.ts';
import { useLocale, useStore } from '../../app/hooks.ts';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardTitle, metricIdsOf } from '../../app/cards.ts';
import { ArcoProvider } from '../../ui/arco.tsx';
import { CardModal } from '../CardModal/index.tsx';
import { CardPopover } from '../CardPopover/index.tsx';
import { CardView } from '../CardView/index.tsx';
import { Stack } from '../Stack/index.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

/** A single-edge card measures its own border box and the frame so only the free axis is clamped. */
export function EdgeDockCard({
  card,
  anchor,
  snapshot,
  store,
  t,
  now
}) {
  const preset = presetFor(anchor);
  const box = resolveCardBox(card, preset, {
    single: true
  });
  const cardRef = useRef(null);
  const [geometry, setGeometry] = useState(null);
  const titleReserve = cardTitle(card) === null ? 0 : 7;
  useEffect(() => {
    const node = cardRef.current;
    const frame = document.querySelector('[data-shell-overlay]');
    if (node === null || node === undefined || frame === null || frame === undefined) return undefined;
    const read = () => {
      const frameRect = frame.getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      const raw = typeof getComputedStyle === 'function'
        ? getComputedStyle(frame).getPropertyValue('--dsh-frame-top-clearance')
        : '';
      const topClearance = Number.parseFloat(raw);
      const safeTop = Number.isFinite(topClearance) ? topClearance : 0;
      const next = {
        frame: {
          left: 0,
          top: 0,
          right: frameRect.width,
          bottom: frameRect.height,
          width: frameRect.width,
          height: frameRect.height,
        },
        width: rect.width,
        height: rect.height,
        topClearance: safeTop,
        key: [
          frameRect.width, frameRect.height,
          rect.width, rect.height, safeTop,
        ].map(value => Math.round(value * 100) / 100).join('|'),
      };
      setGeometry(previous => previous?.key === next.key ? previous : next);
    };
    read();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(read);
      observer.observe(node);
      observer.observe(frame);
      window.addEventListener('resize', read);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', read);
      };
    }
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [card.id, anchor.edge]);
  const freeValue = anchor.edge === 'left' || anchor.edge === 'right' ? anchor.y : anchor.x;
  const raw = geometry === null
    ? edgeDockStyle({ edge: anchor.edge, value: freeValue })
    : edgeDockStyle({
      edge: anchor.edge,
      value: freeValue,
      frame: geometry.frame,
      cardWidth: geometry.width,
      cardHeight: geometry.height,
      topClearance: geometry.topClearance,
    });
  const style: any = {
    ...raw,
    ...(preset.maxHeight === null ? {} : { maxHeight: preset.maxHeight }),
    overflowX: preset.overflowX,
    overflowY: preset.overflowY,
    ...(titleReserve === 0 ? {} : { paddingTop: titleReserve }),
    ...(box.width === undefined ? {} : { width: box.width }),
  };
  // The title overhangs the card border by 7px; move only the wrapper so the
  // border itself keeps the dock line while the title remains unclipped.
  if (titleReserve > 0) {
    if (anchor.edge === 'top') {
      style.top = `calc(var(--dsh-frame-top-clearance, 0px) + ${16 - titleReserve}px)`;
    } else if (anchor.edge === 'left' || anchor.edge === 'right') {
      style.top = Number(raw.top) - titleReserve;
    }
  }
  return <div className={css.edge} style={style}><CardView cardRef={cardRef} card={card} metrics={metricIdsOf(card).map(id => snapshot.metrics.find(metric => metric.id === id))} box={box} fillParentWidth={box.width !== undefined} store={store} t={t} now={now} index={0} count={1} onMove={() => {}} onDelete={id => store.mutateLayout(current => ({
        ...current,
        cards: current.cards.filter(entry => entry.id !== id)
      }))} onEdit={(trigger: any) => store.openCardEditor?.(card.id, trigger)} onDragStart={(event, dragged) => store.beginDrag(dragged, event, {
        kind: 'edge',
        edge: anchor.edge
      })} /></div>;
}

/** The one editor host of the overlay: any card menu can open it without leaving the main view. */
export function CardEditorHost({
  ctx,
  store,
  state,
  t,
  active
}) {
  const editor = state.cardEditor;
  const card = editor === null || editor === undefined ? undefined : state.layout?.cards?.find(entry => entry.id === editor.cardId);
  if (editor === null || editor === undefined || card === undefined || state.definitions === null) return null;
  const close = () => {
    const trigger = editor.trigger;
    store.closeCardEditor();
    if (trigger?.isConnected !== false) setTimeout(() => trigger?.focus?.(), 0);
  };
  return <ArcoProvider><CardModal ctx={ctx} store={store} definitions={state.definitions} state={state} t={t} active={active} card={card} onClose={close} onSaved={close} onError={() => {}} /></ArcoProvider>;
}
export function InfoPanel({
  ctx,
  store
}) {
  const state = useStore(store);
  const active = useLocale(ctx);
  const t = useMemo(() => makeT(active), [active]);
  const [now, setNow] = useState(Date.now());
  const [popover, setPopover] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const dispose = store.start();
    return dispose;
  }, [store]);
  const snapshot = state.snapshot;
  const layout = state.layout;
  if (snapshot === null || layout === null) {
    if (state.ready === true && state.banner) {
      return <><div className={css.layer}><div className={kit.stack} style={{
            top: 'calc(var(--dsh-frame-top-clearance, 0px) + 16px)',
            right: 16,
            alignItems: 'flex-end',
            pointerEvents: 'auto'
          }}><div className={kit.chip} style={{
              color: 'var(--dsw-alias-state-error-primary)'
            }}><span>{`info-card: ${state.banner}`}</span><button type="button" className={kit.btn} onClick={() => {
                void store.loadSnapshot('refresh');
              }}>{t('reload')}</button></div></div></div></>;
    }
    return null;
  }
  const safeLayout = sanitizeLayout(layout);
  const all = safeLayout.cards.filter(card => card.hidden !== true).map(card => ({
    card,
    anchor: effectiveAnchor(card, state.slotLive)
  })).filter(entry => entry.anchor !== undefined);
  const anchored = all.filter(entry => entry.anchor.kind === 'floating');
  const freeCards = all.filter(entry => entry.anchor.kind === 'free');
  const edgeCards = all.filter(entry => entry.anchor.kind === 'edge');
  const cornerCards = zone => anchored.filter(entry => entry.anchor.zone === zone).map(entry => entry.card);
  const byId = new Map<string, any>(all.map(entry => [entry.card.id, entry.card]));
  const popoverCard = popover === null ? undefined : byId.get(popover.cardId);
  const drag = state.drag;
  const slotCount = slot => safeLayout.cards.filter(card => {
    const anchor = cardAnchor(card);
    return anchor.kind === 'slot' && anchor.slot === slot;
  }).length;
  const openPopover = ({
    cardId,
    rect,
    trigger
  }) => setPopover({
    cardId,
    rect,
    trigger
  });
  const closePopover = () => {
    const trigger = popover?.trigger;
    setPopover(null);
    if (trigger !== undefined) setTimeout(() => trigger.focus?.(), 0);
  };
  const dockEdges = drag?.active && drag.snap
    ? [drag.snap.horizontal, drag.snap.vertical].filter(edge => edge !== null && edge !== undefined)
    : [];
  const bandInset = DOCK_INSET - EDGE_ZONE;
  const dockBandStyle = edge => edge === 'left'
    ? { width: EDGE_ZONE, left: bandInset }
    : edge === 'right'
      ? { width: EDGE_ZONE, right: bandInset }
      : edge === 'top'
        ? { height: EDGE_ZONE, top: `calc(var(--dsh-frame-top-clearance, 0px) + ${bandInset}px)` }
        : { height: EDGE_ZONE, bottom: bandInset };
  return <><div className={css.layer}>{CORNERS.map(zone => {
        const list = cornerCards(zone);
        if (list.length === 0) return null;
        return <Stack key={zone} zone={zone} cards={list} layout={safeLayout} store={store} t={t} now={now} onOpen={openPopover} />;
      })}{freeCards.map(({
        card,
        anchor
      }) => {
        const box = resolveCardBox(card, presetFor(anchor), {
          single: true
        });
        return <div key={card.id} className={css.free} style={{
          left: anchor.x,
          top: anchor.y,
          ...(box.width === undefined ? {} : {
            width: box.width
          })
        }}><CardView card={card} metrics={metricIdsOf(card).map(id => snapshot.metrics.find(metric => metric.id === id))} box={box} fillParentWidth={box.width !== undefined} store={store} t={t} now={now} index={0} count={1} onMove={() => {}} onDelete={id => store.mutateLayout(current => ({
            ...current,
            cards: current.cards.filter(entry => entry.id !== id)
          }))} onEdit={(trigger: any) => store.openCardEditor?.(card.id, trigger)} onDragStart={(event, dragged) => store.beginDrag(dragged, event, {
            kind: 'free'
          })} /></div>;
      })}{edgeCards.map(({
        card,
        anchor
      }) => <EdgeDockCard key={card.id} card={card} anchor={anchor} snapshot={snapshot} store={store} t={t} now={now} />)}<div className={kit.sr} role="status" aria-live="polite">{state.announcement}</div></div>{drag?.active && drag.mode === 'pin' ? <div className={css.dragmask}></div> : null}{drag?.active && drag.mode === 'pin' ? ['left', 'right', 'top', 'bottom'].map(edge => <div key={edge} className={css.dockZone} data-dock-zone={edge} data-active={dockEdges.includes(edge) ? 'true' : 'false'} style={dockBandStyle(edge)}></div>) : null}{drag?.active && drag.mode === 'pin' ? Object.entries(drag.rects as Record<string, any>).map(([slot, rect]) => <div key={slot} className={css.slotOutline} data-active={drag.target === slot ? 'true' : 'false'} style={{
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    }}><span className={css.slotTag} data-active={drag.target === slot ? 'true' : 'false'}>{drag.target === slot ? `${t('pinHere')} ${t(SLOT_META[slot].label)} · ${slotCount(slot)}` : `${t(SLOT_META[slot].label)} · ${slotCount(slot)}`}</span></div>) : null}{drag?.active && drag.mode === 'pin' ? <div className={css.draghint}>{t('dragHint')}</div> : null}<CardEditorHost ctx={ctx} store={store} state={state} t={t} active={active} />{popover !== null && popoverCard !== undefined ? <CardPopover card={popoverCard} metrics={metricIdsOf(popoverCard).map(id => snapshot.metrics.find(metric => metric.id === id))} anchor={popover.rect} store={store} t={t} now={now} onClose={closePopover} onEdit={() => store.openBuilder?.()} /> : null}</>;
}
