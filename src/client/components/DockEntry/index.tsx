/** Composer dock entry with its own popover. */
import * as React from 'react';
import { useMemo, useState } from 'react';
import { makeT } from '../../app/i18n.ts';
import { useLocale, useStore } from '../../app/hooks.ts';
import { CardPopover } from '../CardPopover/index.tsx';
import { metricIdsOf } from '../../app/cards.ts';
import { Stack } from '../Stack/index.tsx';
export function DockEntry({
  ctx,
  store
}) {
  const state = useStore(store);
  const active = useLocale(ctx);
  const t = useMemo(() => makeT(active), [active]);
  const [popover, setPopover] = useState(null);
  const closePopover = () => {
    const trigger = popover?.trigger;
    setPopover(null);
    if (trigger !== undefined) setTimeout(() => trigger.focus?.(), 0);
  };
  const layout = state.layout;
  if (layout === null) return null;
  const cards = layout.cards.filter(card => card.zone === 'composer-dock' && card.hidden !== true);
  if (cards.length === 0) return null;
  const byId = new Map<string, any>(cards.map(card => [card.id, card]));
  const popoverCard = popover === null ? undefined : byId.get(popover.cardId);
  return <><Stack zone="composer-dock" cards={cards} layout={layout} store={store} t={t} now={Date.now()} onOpen={({
      cardId,
      rect,
      trigger
    }) => setPopover({
      cardId,
      rect,
      trigger
    })} />{popover !== null && popoverCard !== undefined ? <CardPopover card={popoverCard} metrics={metricIdsOf(popoverCard).map(id => state.snapshot?.metrics?.find(metric => metric.id === id))} anchor={popover.rect} store={store} t={t} now={Date.now()} onClose={closePopover} onEdit={() => store.openBuilder?.()} /> : null}</>;
}
