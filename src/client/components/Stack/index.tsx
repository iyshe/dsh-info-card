/** Floating corner stack with in-zone reordering. */
import * as React from 'react';
import { useMemo, useRef } from 'react';
import { presetFor, resolveCardBox } from '../../app/placement-presets.ts';
import { metricIdsOf } from '../../app/cards.ts';
import { useStore } from '../../app/hooks.ts';
import { CardView } from '../CardView/index.tsx';
import { useFlip } from '../Flip/index.tsx';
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
  const state = useStore(store);
  const stackRef = useRef(null);
  const preset = presetFor({
    kind: 'floating',
    zone
  });
  const dock = preset.axis === 'row';
  const offsets = layout.zones[zone] ?? {
    offsetX: 16,
    offsetY: 16
  };
  const drag = state.drag;
  const sorting = drag?.mode === 'sort' && drag.source?.kind === 'floating' && drag.source.zone === zone;
  const sortIds = sorting ? drag.sort?.ids : undefined;
  const cardsById = useMemo(() => new Map<string, any>(layout.cards.map(card => [card.id, card])), [layout.cards]);
  const byId = useMemo(() => new Map<string, any>(cards.map(card => [card.id, card])), [cards]);
  const ordered = useMemo(() => {
    if (Array.isArray(sortIds)) {
      const preview = sortIds.map(id => byId.get(id)).filter(card => card !== undefined);
      if (preview.length === cards.length) return preview;
    }
    return cards;
  }, [byId, cards, sortIds]);
  const placeholderId = sorting ? drag.cardId : undefined;
  useFlip(stackRef, ordered.map(card => card.id), placeholderId);
  const move = (id, delta) => {
    const ids = ordered.map(card => card.id);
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
    store.announce(`${t('sortedTo')} ${to + 1}`);
  };
  const metricsOf = card => metricIdsOf(card).map(id => store.getSnapshot().snapshot?.metrics?.find(metric => metric.id === id));
  // The corner owns the horizontal/vertical seat, so a stored card-level
  // alignment must not pull a right-corner card to the left of the stack.
  const boxOf = card => resolveCardBox({ ...card, align: undefined }, preset, {
    single: ordered.length === 1
  });
  const beginDrag = (event, cardItem) => store.beginDrag(cardItem, event, {
    kind: 'floating',
    zone,
    axis: preset.axis,
    ids: ordered.map(card => card.id),
    container: stackRef.current
  });
  if (cards.length === 0) return null;
  return <div ref={stackRef} className={kit.stack} data-stack="" data-zone={zone} style={dock ? {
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
  }}>{ordered.map((card, index) => <CardView key={card.id} card={card} metrics={metricsOf(card)} box={boxOf(card)} store={store} t={t} now={now} index={index} count={ordered.length} sortPlaceholder={placeholderId === card.id} onMove={move} onDelete={id => store.mutateLayout(current => ({
    ...current,
    cards: current.cards.filter(entry => entry.id !== id)
  }))} onEdit={(trigger: any) => store.openCardEditor?.(card.id, trigger)} onDragStart={beginDrag} />)}</div>;
}
