/** Slot strip, slot occupancy entry and its probe span. */
import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cardAnchor, effectiveAnchor, sortSlotCards } from '../../app/constants.ts';
import { makeT } from '../../app/i18n.ts';
import { useLocale, useStore } from '../../app/hooks.ts';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { CardView } from '../CardView/index.tsx';
import { CardPopover } from '../CardPopover/index.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';
function probeSpan(slot) {
  return <span data-info-card-probe={slot} aria-hidden="true" style={{
    display: 'block',
    width: 0,
    height: 0,
    overflow: 'hidden',
    pointerEvents: 'none'
  }}></span>;
}
export function SlotStrip({
  slot,
  cards,
  layout,
  store,
  t,
  now,
  wide = true,
  onOpen
}) {
  const [drag, setDrag] = useState(null);
  const refs = useRef(new Map());
  const preset = presetFor({
    kind: 'slot',
    slot
  }, {
    wide
  });
  const ordered = useMemo(() => sortSlotCards(cards), [cards]);
  const slide = (id, delta) => {
    const ids = ordered.map(card => card.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    store.mutateLayout(current => {
      const orderById = new Map(ids.map((cardId, index) => [cardId, index]));
      return {
        ...current,
        cards: current.cards.map(card => orderById.has(card.id) ? {
          ...card,
          anchor: {
            ...cardAnchor(card),
            kind: 'slot',
            slot,
            order: orderById.get(card.id),
            fallback: cardAnchor(card).fallback ?? 'hide'
          }
        } : card)
      };
    });
    store.announce(`${t('slotZones')} ${to + 1}`);
  };
  const beginDrag = (event, card, index) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rects = ordered.map(entry => ({
      id: entry.id,
      rect: refs.current.get(entry.id)?.getBoundingClientRect()
    }));
    const start = {
      x: event.clientX,
      y: event.clientY
    };
    let active = false;
    const compute = (clientX, clientY) => {
      let target = 0;
      rects.forEach((entry, entryIndex) => {
        if (entry.rect === undefined) return;
        const vertical = preset.axis === 'column';
        const middle = vertical ? entry.rect.top + entry.rect.height / 2 : entry.rect.left + entry.rect.width / 2;
        if ((vertical ? clientY : clientX) > middle) target = entryIndex + 1;
      });
      return Math.max(0, Math.min(ordered.length - 1, target));
    };
    const onMoveEvent = moveEvent => {
      if (!active && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 5) return;
      active = true;
      setDrag({
        id: card.id,
        from: index,
        active: true,
        x: moveEvent.clientX,
        y: moveEvent.clientY,
        target: compute(moveEvent.clientX, moveEvent.clientY)
      });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMoveEvent);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    };
    const onUp = upEvent => {
      cleanup();
      if (!active) {
        setDrag(null);
        return;
      }
      const target = compute(upEvent.clientX, upEvent.clientY);
      setDrag(null);
      if (target !== index) slide(card.id, target - index);
    };
    const onKey = keyEvent => {
      if (keyEvent.key !== 'Escape') return;
      cleanup();
      setDrag(null);
    };
    window.addEventListener('pointermove', onMoveEvent);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
  };
  const metricsOf = (card: any): any[] => card.metrics.map(id => store.getSnapshot().snapshot?.metrics?.find(metric => metric.id === id));
  const boxOf = (card: any) => resolveCardBox(card, preset, {
    single: ordered.length === 1
  });
  return <div className={css.slotstrip} data-slotstrip="" data-slot={slot} data-axis={preset.axis} data-overflow-x={preset.overflowX} data-overflow-y={preset.overflowY} style={{
    maxHeight: preset.maxHeight ?? undefined
  }}>{ordered.map((card, index) => <React.Fragment key={card.id}>{drag?.active && drag.target === index ? <div className={kit.insert} data-dock={preset.axis === 'row' ? 'true' : 'false'}></div> : null}<CardView card={card} metrics={metricsOf(card)} box={boxOf(card)} store={store} t={t} now={now} index={index} count={ordered.length} onMove={slide} onDelete={id => store.mutateLayout(current => ({
        ...current,
        cards: current.cards.filter(entry => entry.id !== id)
      }))} onEdit={() => store.openBuilder?.()} onDragStart={(event, cardItem) => store.beginDrag(cardItem, event, {
        kind: 'slot',
        slot
      })} cardRef={element => {
        if (element) refs.current.set(card.id, element);else refs.current.delete(card.id);
      }} /></React.Fragment>)}{drag?.active ? <div className={kit.ghost} style={{
      left: drag.x + 12,
      top: drag.y + 12
    }}><div className={kit.chip}>{ordered[drag.from]?.label ?? t('drag')}</div></div> : null}</div>;
}
export function SlotEntry({
  ctx,
  store,
  slot,
  wide = true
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
  const layout = state.layout;
  if (layout === null) return probeSpan(slot);
  const cards = layout.cards.filter(card => {
    if (card.hidden === true) return false;
    const anchor = effectiveAnchor(card, state.slotLive);
    return anchor?.kind === 'slot' && anchor.slot === slot;
  });
  if (cards.length === 0) return probeSpan(slot);
  const preset = presetFor({
    kind: 'slot',
    slot
  }, {
    wide
  });
  const byId = new Map<string, any>(cards.map(card => [card.id, card]));
  const popoverCard = popover === null ? undefined : byId.get(popover.cardId);
  const open = ({
    cardId,
    rect,
    trigger
  }) => setPopover({
    cardId,
    rect,
    trigger
  });
  const close = () => {
    const trigger = popover?.trigger;
    setPopover(null);
    if (trigger !== undefined) setTimeout(() => trigger.focus?.(), 0);
  };
  const popoverNode = popover !== null && popoverCard !== undefined ? <CardPopover card={popoverCard} metrics={popoverCard.metrics.map(id => state.snapshot?.metrics?.find(metric => metric.id === id))} anchor={popover.rect} store={store} t={t} now={now} onClose={close} onEdit={() => store.openBuilder?.()} /> : null;
  if (preset.fallback === 'dot') {
    return <>{probeSpan(slot)}<div className={css.footerstrip} data-wide="false">{cards.map(card => <button key={card.id} type="button" className={css.dotbutton} aria-label={card.label ?? t('details')} onClick={event => open({
        cardId: card.id,
        rect: event.currentTarget.getBoundingClientRect(),
        trigger: event.currentTarget
      })}><span className={kit.dot}></span></button>)}</div>{popoverNode}</>;
  }
  const strip = <SlotStrip slot={slot} cards={cards} layout={layout} store={store} t={t} now={now} wide={wide} onOpen={open} />;
  const chrome = slot === 'shell.bottom' ? <div className={css.bottom}>{strip}</div> : slot === 'conversation.input.dock' ? <div className={css.dockabove}>{strip}</div> : slot === 'conversation.composer.dock' ? <div className={css.dockbelow}>{strip}</div> : <div className={css.footerstrip} data-wide="true">{strip}</div>;
  return <>{probeSpan(slot)}{chrome}{popoverNode}</>;
}