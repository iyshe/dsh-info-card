/** Cards page: the preview grid and the editor dialog. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Popconfirm, popupProps } from '../../ui/arco.tsx';
import { effectiveAnchor } from '../../app/constants.ts';
import { cardSummary } from '../../app/format.ts';
import { PLACEMENT_TOKENS, presetFor } from '../../app/placement-presets.ts';
import { CardPreview } from '../../components/CardPreview/index.tsx';
import { CardModal } from '../../components/CardModal/index.tsx';
import { previewScale } from '../../components/scale.ts';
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
    return <section className="dsh-ip-pg-pane"><div className="dsh-ip-pg-skeleton" /><div className="dsh-ip-pg-skeleton" /></section>;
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
  return <section className="dsh-ip-pg-pane"><p className="dsh-ip-pg-note">{t('positionHint')}</p>{layout.cards.length === 0 ? <div className="dsh-ip-pg-empty"><p className="dsh-ip-pg-emptytext">{t('noCards')}</p><button type="button" className="dsh-ip-pg-action" data-variant="primary" onClick={openCreate}>{`+ ${t('newCard')}`}</button></div> : <div className="dsh-ip-pg-tiles">{layout.cards.map(card => <CardTile key={card.id} card={card} metrics={metricsFor(card)} slotLive={state.slotLive} t={t} onEdit={() => openEdit(card)} onDelete={() => deleteCard(card.id)} />)}</div>}{modal !== null ? <CardModal ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} card={modal.card} onClose={closeModal} onSaved={closeModal} onError={onError} /> : null}</section>;
}

/** One grid cell: a 1:1 preview scaled to fit, then the summary and its actions. */
export function CardTile({
  card,
  metrics,
  slotLive,
  t,
  onEdit,
  onDelete
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [reserved, setReserved] = useState<number | undefined>(undefined);
  const preset = presetFor(effectiveAnchor(card, slotLive), {
    wide: true
  });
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
  }, [card, metrics, slotLive]);
  const summary = cardSummary(card, metrics.length, t);
  return <div className="dsh-ip-pg-tile"><div className="dsh-ip-pg-tilebox" ref={boxRef} style={reserved === undefined ? undefined : {
      height: reserved
    }}><div className="dsh-ip-pg-tilepreview" ref={previewRef} style={{
      transform: `scale(${scale})`
    }}><CardPreview card={card} metrics={metrics} emptyHint={t('cardNoMetrics')} preset={preset} referenceWidth={PLACEMENT_TOKENS.previewWidth} /></div></div><span className="dsh-ip-pg-tiletitle">{card.label ?? card.id}</span><span className="dsh-ip-pg-tilesub">{metrics.map(metric => metric.label).join(' · ') || t('cardNoMetrics')}</span><span className="dsh-ip-pg-tilesub">{summary}</span><div className="dsh-ip-pg-tileactions" data-actions="hover"><button type="button" className="dsh-ip-pg-action" data-variant="ghost" onClick={onEdit}>{t('modeEdit')}</button><Popconfirm title={t('deleteCardConfirm')} okText={t('remove')} cancelText={t('cancel')} onOk={onDelete} {...popupProps()}><button type="button" className="dsh-ip-pg-action" data-variant="ghost" data-danger="true">{t('remove')}</button></Popconfirm></div></div>;
}