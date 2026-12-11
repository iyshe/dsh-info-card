/** Cards page: the card grid and the editor dialog. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button, Empty, Popconfirm, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { cardAnchor } from '../../app/constants.ts';
import { CardPreview } from '../../components/CardPreview/index.tsx';
import { CardModal } from '../../components/CardModal/index.tsx';
import { previewScale, sizeLabel } from '../../components/scale.ts';
export function CardsPage({
  ctx,
  store,
  definitions,
  state,
  t,
  active,
  intent,
  onIntentHandled,
  onNavigate,
  onError = (failure: any) => {}
}) {
  const [modal, setModal] = useState(null);
  const layout = state.layout;
  const defs = definitions.defs ?? [];
  const snapshot = state.snapshot;
  const metricsById = new Map<string, any>((snapshot?.metrics ?? []).map(metric => [metric.id, metric]));
  const labelOfMetric = (id: string): string => defs.find(def => def.id === id)?.label ?? metricsById.get(id)?.label ?? id;
  const openCreate = () => {
    if (layout === null) return;
    setModal({
      card: null
    });
  };
  const openEdit = card => setModal({
    card
  });
  const closeModal = () => setModal(null);
  const deleteCard = id => {
    store.mutateLayout(current => ({
      ...current,
      cards: current.cards.filter(entry => entry.id !== id)
    }));
  };
  useEffect(() => {
    if (intent?.tab === 'cards' && intent.action === 'create') {
      openCreate();
      onIntentHandled();
    }
  }, [intent]);
  if (layout === null) {
    return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{t('cardsTab')}</h3></div><div className="dsh-ip-hint">{t('loading')}</div></section>;
  }
  const metricsFor = card => card.metrics.map(id => {
    const metric = metricsById.get(id);
    return metric === undefined ? {
      label: labelOfMetric(id),
      text: '—'
    } : {
      label: labelOfMetric(id),
      text: metric.text
    };
  });
  return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><div><h3 className="dsh-ip-panel-title">{t('cardsTab')}</h3><div className="dsh-ip-hint">{`${layout.cards.length} ${t('cardCount')}`}</div></div><Button size="small" onClick={openCreate}>{`+ ${t('newCard')}`}</Button></div><div className="dsh-ip-hint">{t('positionHint')}</div>{layout.cards.length === 0 ? <div className="dsh-ip-empty"><Empty description={t('noCards')} /><Button size="small" onClick={openCreate}>{`+ ${t('newCard')}`}</Button></div> : <div className="dsh-ip-grid">{layout.cards.map(card => <CardTile key={card.id} card={card} metrics={metricsFor(card)} t={t} onEdit={() => openEdit(card)} onDelete={() => deleteCard(card.id)} />)}</div>}{modal !== null ? <CardModal ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} card={modal.card} onClose={closeModal} onSaved={closeModal} onError={onError} /> : null}</section>;
}

/** One grid cell: a 1:1 preview scaled to fit, plus the row of actions. */
function CardTile({
  card,
  metrics,
  t,
  onEdit,
  onDelete
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [reserved, setReserved] = useState<number | undefined>(undefined);
  useEffect(() => {
    const box = boxRef.current;
    const preview = previewRef.current;
    if (box === null || preview === null || typeof ResizeObserver !== 'function') return;
    const measure = () => {
      const available = box.clientWidth;
      const natural = previewRef.current;
      if (natural === null || available === 0) return;
      const next = previewScale(natural.offsetWidth, natural.offsetHeight, available);
      setScale(next.scale);
      setReserved(next.height);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(preview);
    measure();
    return () => observer.disconnect();
  }, [card, metrics]);
  return <div className="dsh-ip-tile"><div className="dsh-ip-tilebox" ref={boxRef} style={reserved === undefined ? undefined : {
      height: reserved
    }}><div className="dsh-ip-tilepreview" ref={previewRef} style={{
      transform: `scale(${scale})`
    }}><CardPreview card={card} metrics={metrics} emptyHint={t('cardNoMetrics')} /></div></div><div className="dsh-ip-tilemeta"><span className="dsh-ip-strong">{card.label ?? card.id}</span><span className="dsh-ip-hint">{metrics.map(metric => metric.label).join(' · ') || t('cardNoMetrics')}</span><span className="dsh-ip-inline" style={{
        gap: 6,
        flexWrap: 'wrap'
      }}><span className="dsh-ip-chip">{card.layout === 'inline' ? t('inline') : t('rows')}</span><span className="dsh-ip-chip">{sizeLabel(card, t('widthAuto'))}</span><span className="dsh-ip-chip">{anchorLabel(card, t)}</span></span></div><div className="dsh-ip-tilefoot"><Space size={6}><Button size="small" onClick={onEdit}>{t('modeEdit')}</Button><Popconfirm title={t('deleteCardConfirm')} okText={t('remove')} cancelText={t('cancel')} onOk={onDelete} {...popupProps()}><Button size="small" status="danger">{t('remove')}</Button></Popconfirm></Space></div></div>;
}

/** Short human label for where a card sits, kept next to the tile. */
function anchorLabel(card, t) {
  const anchor = cardAnchor(card);
  if (anchor.kind === 'slot') {
    const keys = {
      'shell.bottom': 'slotBottom',
      'conversation.input.dock': 'slotInputDock',
      'conversation.composer.dock': 'slotComposerDock',
      'sidebar.footer.action': 'slotSidebarFooter'
    };
    return t(keys[anchor.slot] ?? 'anchorSlot');
  }
  if (anchor.kind === 'free') return t('freePosition');
  const zones = {
    'top-left': 'zoneTopLeft',
    'top-right': 'zoneTopRight',
    'bottom-left': 'zoneBottomLeft',
    'bottom-right': 'zoneBottomRight'
  };
  return t(zones[anchor.zone] ?? 'anchorFloating');
}