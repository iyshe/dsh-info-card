/** Slot strip, slot occupancy entry and its probe span. */
import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cardAnchor, effectiveAnchor, sanitizeLayout, sortSlotCards } from '../../app/constants.ts';
import { makeT } from '../../app/i18n.ts';
import { useLocale, useStore } from '../../app/hooks.ts';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { cardTitle, metricIdsOf } from '../../app/cards.ts';
import { CardView } from '../CardView/index.tsx';
import { CardPopover } from '../CardPopover/index.tsx';
import { useFlip } from '../Flip/index.tsx';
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
  const state = useStore(store);
  const stripRef = useRef(null);
  const preset = presetFor({
    kind: 'slot',
    slot
  }, {
    wide
  });
  const drag = state.drag;
  const sorting = drag?.mode === 'sort' && drag.source?.kind === 'slot' && drag.source.slot === slot;
  const sortIds = sorting ? drag.sort?.ids : undefined;
  const cardsById = useMemo(() => new Map<string, any>(cards.map(card => [card.id, card])), [cards]);
  const ordered = useMemo(() => {
    if (Array.isArray(sortIds)) {
      const preview = sortIds.map(id => cardsById.get(id)).filter(card => card !== undefined);
      if (preview.length === cards.length) return preview;
    }
    return sortSlotCards(cards);
  }, [cards, cardsById, sortIds]);
  const placeholderId = sorting ? drag.cardId : undefined;
  useFlip(stripRef, ordered.map(card => card.id), placeholderId);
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
    store.announce(`${t('sortedTo')} ${to + 1}`);
  };
  const metricsOf = (card: any): any[] => metricIdsOf(card).map(id => store.getSnapshot().snapshot?.metrics?.find(metric => metric.id === id));
  const boxOf = (card: any) => resolveCardBox(card, preset, {
    single: ordered.length === 1
  });
  const beginDrag = (event, cardItem) => store.beginDrag(cardItem, event, {
    kind: 'slot',
    slot,
    axis: preset.axis,
    ids: ordered.map(card => card.id),
    container: stripRef.current
  });
  return <div ref={stripRef} className={css.slotstrip} data-slotstrip="" data-slot={slot} data-axis={preset.axis} data-overflow-x={preset.overflowX} data-overflow-y={preset.overflowY} style={{
    maxHeight: preset.maxHeight ?? undefined
  }}>{ordered.map((card, index) => <CardView key={card.id} card={card} metrics={metricsOf(card)} box={boxOf(card)} store={store} t={t} now={now} index={index} count={ordered.length} sortPlaceholder={placeholderId === card.id} onMove={slide} onDelete={id => store.mutateLayout(current => ({
    ...current,
    cards: current.cards.filter(entry => entry.id !== id)
  }))} onEdit={(trigger: any) => store.openCardEditor?.(card.id, trigger)} onDragStart={beginDrag} />)}</div>;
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
  const safeLayout = sanitizeLayout(layout);
  const cards = safeLayout.cards.filter(card => {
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
  const popoverNode = popover !== null && popoverCard !== undefined ? <CardPopover card={popoverCard} metrics={metricIdsOf(popoverCard).map(id => state.snapshot?.metrics?.find(metric => metric.id === id))} anchor={popover.rect} store={store} t={t} now={now} onClose={close} onEdit={() => store.openBuilder?.()} /> : null;
  if (preset.fallback === 'dot') {
    return <>{probeSpan(slot)}<div className={css.footerstrip} data-wide="false">{cards.map(card => <button key={card.id} type="button" className={css.dotbutton} aria-label={cardTitle(card) ?? t('details')} onClick={event => open({
        cardId: card.id,
        rect: event.currentTarget.getBoundingClientRect(),
        trigger: event.currentTarget
      })}><span className={kit.dot}></span></button>)}</div>{popoverNode}</>;
  }
  const strip = <SlotStrip slot={slot} cards={cards} layout={safeLayout} store={store} t={t} now={now} wide={wide} onOpen={open} />;
  const chrome = slot === 'shell.bottom' ? <div className={css.bottom}>{strip}</div> : slot === 'conversation.input.dock' ? <div className={css.dockabove}>{strip}</div> : slot === 'conversation.composer.dock' ? <div className={css.dockbelow}>{strip}</div> : <div className={css.footerstrip} data-wide="true">{strip}</div>;
  return <>{probeSpan(slot)}{chrome}{popoverNode}</>;
}
