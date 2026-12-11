/** Floating corner stack with in-zone reordering. */
import * as React from 'react';
import { useMemo, useRef, useState } from 'react';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { CardView } from '../CardView/index.tsx';
import kit from '../CardKit/kit.module.css';
export function Stack({
  zone,
  cards,
  layout,
  store,
  t,
  now,
  onOpen
}) {
  const [drag, setDrag] = useState(null);
  const refs = useRef(new Map());
  const preset = presetFor({
    kind: 'floating',
    zone
  });
  const dock = preset.axis === 'row';
  const offsets = layout.zones[zone] ?? {
    offsetX: 16,
    offsetY: 16
  };
  const cardsById = useMemo(() => new Map<string, any>(layout.cards.map(card => [card.id, card])), [layout.cards]);
  const move = (id, delta) => {
    const ids = cards.map(card => card.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    store.mutateLayout(current => {
      const zoneIds = current.cards.filter(card => card.zone === zone).map(card => card.id);
      const fromIndex = zoneIds.indexOf(id);
      zoneIds.splice(fromIndex, 1);
      zoneIds.splice(to, 0, id);
      let cursor = 0;
      return {
        ...current,
        cards: current.cards.map(card => card.zone === zone ? cardsById.get(zoneIds[cursor++]) : card)
      };
    });
    store.announce(`${t('zone')} ${zone} ${to + 1}`);
  };
  const beginDrag = (event, card, index) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rects = cards.map(entry => ({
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
        const middle = dock ? entry.rect.left + entry.rect.width / 2 : entry.rect.top + entry.rect.height / 2;
        if ((dock ? clientX : clientY) > middle) target = entryIndex + 1;
      });
      return Math.max(0, Math.min(cards.length - 1, target));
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
      if (target === index) return;
      store.mutateLayout(current => {
        const zoneIds = current.cards.filter(entry => entry.zone === zone).map(entry => entry.id);
        const fromIndex = zoneIds.indexOf(card.id);
        zoneIds.splice(fromIndex, 1);
        zoneIds.splice(target, 0, card.id);
        let cursor = 0;
        return {
          ...current,
          cards: current.cards.map(entry => entry.zone === zone ? cardsById.get(zoneIds[cursor++]) : entry)
        };
      });
      store.announce(`${t('zone')} ${target + 1}`);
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
  const metricsOf = card => card.metrics.map(id => store.getSnapshot().snapshot?.metrics?.find(metric => metric.id === id));
  const boxOf = card => resolveCardBox(card, preset, {
    single: cards.length === 1
  });
  if (cards.length === 0) return null;
  return <div className={kit.stack} data-stack="" data-zone={zone} style={dock ? {
    position: 'relative',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    width: '100%',
    pointerEvents: 'none'
  } : {
    ...(zone.startsWith('top') ? {
      top: `calc(var(--dsh-frame-top-clearance, 0px) + ${offsets.offsetY ?? 16}px)`
    } : {
      bottom: offsets.offsetY ?? 16
    }),
    ...(zone.endsWith('left') ? {
      left: offsets.offsetX ?? 16
    } : {
      right: offsets.offsetX ?? 16
    }),
    alignItems: preset.alignX,
    maxHeight: preset.maxHeight ?? undefined,
    overflowX: preset.overflowX,
    overflowY: preset.overflowY,
    width: `calc(100% - ${(offsets.offsetX ?? 16) * 2}px)`
  }}>{cards.map((card, index) => <React.Fragment key={card.id}>{drag?.active && drag.target === index ? <div className={kit.insert} data-dock={dock ? 'true' : 'false'}></div> : null}<CardView card={card} metrics={metricsOf(card)} box={boxOf(card)} store={store} t={t} now={now} index={index} count={cards.length} onMove={move} onDelete={id => store.mutateLayout(current => ({
        ...current,
        cards: current.cards.filter(entry => entry.id !== id)
      }))} onEdit={() => store.openBuilder?.()} onDragStart={(event, card) => store.beginDrag(card, event, {
        kind: 'floating',
        zone
      })} cardRef={element => {
        if (element) refs.current.set(card.id, element);else refs.current.delete(card.id);
      }} /></React.Fragment>)}{drag?.active && drag.target === cards.length - 1 ? <div className={kit.insert} data-dock={dock ? 'true' : 'false'}></div> : null}{drag?.active ? <div className={kit.ghost} style={{
      left: drag.x + 12,
      top: drag.y + 12
    }}><div className={kit.chip}>{cardsById.get(drag.id)?.label ?? t('drag')}</div></div> : null}</div>;
}