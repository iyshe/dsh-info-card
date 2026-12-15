/** Cards page: the preview grid and the editor dialog. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button, Empty, Popconfirm, Skeleton, popupProps } from '../../ui/arco.tsx';
import { effectiveAnchor, sanitizeCards } from '../../app/constants.ts';
import { PLACEMENT_TOKENS, presetFor } from '../../app/placement-presets.ts';
import { metricIdsOf } from '../../app/cards.ts';
import { CardPreview } from '../../components/CardPreview/index.tsx';
import { CardModal } from '../../components/CardModal/index.tsx';
import { previewScale } from '../../components/scale.ts';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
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
    return <section className={chrome.pane}><Skeleton animation /><Skeleton animation /></section>;
  }
  const cards = sanitizeCards(layout.cards);
  const metricsFor = card => metricIdsOf(card).map(id => {
    const metric = metricsById.get(id);
    return metric === undefined ? {
      id,
      label: labelOfMetric(id),
      text: '—',
      status: 'ok',
      display: {
        type: 'text'
      },
      format: {}
    } : metric;
  });
  return <section className={chrome.pane}>{cards.length === 0 ? <div className={chrome.empty}><Empty description={t('noCards')} /><Button size="small" type="primary" onClick={openCreate}>{`+ ${t('newCard')}`}</Button></div> : <div className={css.tiles}>{cards.map(card => <CardTile key={card.id} card={card} metrics={metricsFor(card)} slotLive={state.slotLive} t={t} onEdit={() => openEdit(card)} onDelete={() => deleteCard(card.id)} />)}</div>}{modal !== null ? <CardModal ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} card={modal.card} onClose={closeModal} onSaved={closeModal} onError={onError} /> : null}</section>;
}

/** The preview ticks like the live card so clock values keep moving. */
function LivePreview({
  card,
  metrics,
  preset,
  t
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <CardPreview card={card} metrics={metrics} emptyHint={t('cardNoMetrics')} preset={preset} referenceWidth={PLACEMENT_TOKENS.previewWidth} t={t} now={now} />;
}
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
  return <div className={css.tile}><div className={css.tilebox} ref={boxRef} style={reserved === undefined ? undefined : {
      height: reserved
    }}><div className={css.tilepreview} ref={previewRef} style={{
      transform: `scale(${scale})`
    }}><LivePreview card={card} metrics={metrics} preset={preset} t={t} /></div></div><div className={css.tileactions}><Button size="small" type="secondary" onClick={onEdit}>{t('modeEdit')}</Button><Popconfirm title={t('deleteCardConfirm')} okText={t('remove')} cancelText={t('cancel')} onOk={onDelete} {...popupProps()}><Button size="small" type="secondary" status="danger">{t('remove')}</Button></Popconfirm></div></div>;
}
