/** Cards page: flat card list, card editor, style preview and delete. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { cardAnchor, FLOATING_ZONES } from '../../app/constants.ts';
import { cardCustomStyle, colorValueOrEmpty } from '../../components/style.ts';
import { ColorField, field, Select, TextInput } from '../../ui/controls.tsx';
export function CardsPage({
  store,
  definitions,
  state,
  t,
  intent,
  onIntentHandled,
  onNavigate
}) {
  const [cardDraft, setCardDraft] = useState(null);
  const [confirmCardDelete, setConfirmCardDelete] = useState(null);
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const snapshot = state.snapshot;
  const blankCard = (zone = 'top-right') => ({
    id: undefined,
    metrics: [],
    layout: 'rows',
    label: '',
    zone: FLOATING_ZONES.includes(zone) ? zone : 'top-right',
    width: {
      unit: 'auto',
      value: 240
    },
    align: {
      horizontal: 'left',
      vertical: 'top'
    },
    colors: {
      background: '',
      text: ''
    },
    hidden: false,
    anchor: {
      kind: 'floating',
      zone: FLOATING_ZONES.includes(zone) ? zone : 'top-right',
      slot: 'shell.bottom',
      fallback: 'hide',
      order: 0,
      x: 120,
      y: 96
    }
  });
  const startNewCard = (zone = 'top-right') => {
    if (store.getSnapshot().layout === null) return;
    setCardDraft(blankCard(zone));
  };
  const startEditCard = card => {
    const anchor = cardAnchor(card);
    setConfirmCardDelete(null);
    setCardDraft({
      id: card.id,
      metrics: [...card.metrics],
      layout: card.layout,
      label: card.label ?? '',
      zone: card.zone,
      width: card.width ?? {
        unit: 'auto',
        value: 240
      },
      align: card.align ?? {
        horizontal: 'left',
        vertical: 'top'
      },
      colors: card.colors ?? {
        background: '',
        text: ''
      },
      hidden: card.hidden === true,
      anchor: {
        kind: anchor.kind,
        zone: anchor.kind === 'floating' ? anchor.zone : FLOATING_ZONES.includes(card.zone) ? card.zone : 'top-right',
        slot: anchor.kind === 'slot' ? anchor.slot : 'shell.bottom',
        fallback: anchor.kind === 'slot' ? anchor.fallback ?? 'hide' : 'hide',
        order: anchor.kind === 'slot' ? anchor.order ?? 0 : 0,
        x: anchor.kind === 'free' ? anchor.x : 120,
        y: anchor.kind === 'free' ? anchor.y : 96
      }
    });
  };
  const nextSlotOrder = slot => {
    const orders = (layout?.cards ?? []).map(cardAnchor).filter(anchor => anchor.kind === 'slot' && anchor.slot === slot).map(anchor => anchor.order ?? 0);
    return orders.length === 0 ? 0 : Math.max(...orders) + 1;
  };
  const saveCard = () => {
    if (cardDraft === null || store.getSnapshot().layout === null) return;
    const anchor = cardDraft.anchor.kind === 'slot' ? {
      kind: 'slot',
      slot: cardDraft.anchor.slot,
      order: cardDraft.id === undefined ? nextSlotOrder(cardDraft.anchor.slot) : cardDraft.anchor.order ?? 0,
      fallback: cardDraft.anchor.fallback ?? 'hide'
    } : cardDraft.anchor.kind === 'free' ? {
      kind: 'free',
      x: Number(cardDraft.anchor.x) || 0,
      y: Number(cardDraft.anchor.y) || 0
    } : {
      kind: 'floating',
      zone: cardDraft.anchor.zone
    };
    const next = {
      id: cardDraft.id ?? `c${Date.now().toString(36).slice(-6)}`,
      zone: anchor.kind === 'floating' ? anchor.zone : FLOATING_ZONES.includes(cardDraft.zone) ? cardDraft.zone : 'top-right',
      metrics: cardDraft.metrics,
      layout: cardDraft.layout,
      label: cardDraft.label.trim() === '' ? null : cardDraft.label.trim(),
      width: {
        unit: cardDraft.width?.unit ?? 'auto',
        value: Number(cardDraft.width?.value) || 240
      },
      align: {
        horizontal: cardDraft.align?.horizontal ?? 'left',
        vertical: cardDraft.align?.vertical ?? 'top'
      },
      colors: {
        background: colorValueOrEmpty(cardDraft.colors?.background),
        text: colorValueOrEmpty(cardDraft.colors?.text)
      },
      hidden: cardDraft.hidden === true,
      anchor
    };
    store.mutateLayout(current => ({
      ...current,
      cards: cardDraft.id === undefined ? [...current.cards, next] : current.cards.map(card => card.id === cardDraft.id ? next : card)
    }));
    setCardDraft(null);
  };
  useEffect(() => {
    if (intent?.tab === 'cards' && intent.action === 'create') {
      startNewCard();
      onIntentHandled();
    }
  }, [intent]);
  if (layout === null) {
    return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{t('cardsTab')}</h3></div><div className="dsh-ip-hint">{t('loading')}</div></section>;
  }
  const metricsById = new Map<string, any>((snapshot?.metrics ?? []).map(metric => [metric.id, metric]));
  const labelOfMetric = (id: string): string => defs.find(def => def.id === id)?.label ?? metricsById.get(id)?.label ?? id;
  const colorSwatch = (value, label) => <span className="dsh-ip-swatch" title={value || t('followTheme')}><i {...value ? {
      style: {
        background: value,
        borderColor: 'transparent'
      }
    } : null}></i>{`${label} ${value || t('followTheme')}`}</span>;
  const deleteCard = id => {
    if (cardDraft?.id === id) setCardDraft(null);
    setConfirmCardDelete(null);
    store.mutateLayout(current => ({
      ...current,
      cards: current.cards.filter(entry => entry.id !== id)
    }));
  };
  const cardRow = card => {
    const names = card.metrics.map(labelOfMetric);
    return <React.Fragment key={card.id}><div className="dsh-ip-listrow"><div className="dsh-ip-listmain"><span className="dsh-ip-strong">{card.label ?? card.id}</span><span className="dsh-ip-hint">{names.length === 0 ? t('cardNoMetrics') : names.join(' · ')}</span><span className="dsh-ip-inline" style={{
            gap: 6,
            flexWrap: 'wrap',
            marginTop: 4
          }}>{colorSwatch(card.colors?.background, t('background'))}{colorSwatch(card.colors?.text, t('textColor'))}<span className="dsh-ip-chip">{card.layout === 'inline' ? t('inline') : t('rows')}</span></span></div><div className="dsh-ip-listactions"><button type="button" className="dsh-ip-btn" onClick={() => startEditCard(card)}>{t('modeEdit')}</button><button type="button" className="dsh-ip-btn" onClick={() => setConfirmCardDelete(confirmCardDelete === card.id ? null : card.id)}>{t('remove')}</button></div></div>{confirmCardDelete === card.id ? <div className="dsh-ip-confirm"><span>{t('deleteCardConfirm')}</span><button type="button" className="dsh-ip-btn" onClick={() => deleteCard(card.id)}>{t('remove')}</button><button type="button" className="dsh-ip-btn" onClick={() => setConfirmCardDelete(null)}>{t('cancel')}</button></div> : null}</React.Fragment>;
  };
  return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><div><h3 className="dsh-ip-panel-title">{t('cardsTab')}</h3><div className="dsh-ip-hint">{`${layout.cards.length} ${t('cardCount')}`}</div></div><button type="button" className="dsh-ip-btn" onClick={() => startNewCard()}>{`+ ${t('newCard')}`}</button></div><div className="dsh-ip-hint">{t('positionHint')}</div>{layout.cards.length === 0 ? <div className="dsh-ip-hint">{t('noCards')}</div> : <div className="dsh-ip-list">{layout.cards.map(cardRow)}</div>}{cardDraft !== null ? <div className="dsh-ip-editor"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{`${cardDraft.id === undefined ? t('modeCreate') : t('modeEdit')}${cardDraft.label.trim() ? ` · ${cardDraft.label.trim()}` : ''}`}</h3><span className="dsh-ip-hint">{`${cardDraft.metrics.length} / 4`}</span></div><div className="dsh-ip-form">{field(t('label'), <TextInput value={cardDraft.label} maxLength={40} onChange={event => setCardDraft({
          ...cardDraft,
          label: event.target.value
        })} />)}{field(t('layout'), <Select value={cardDraft.layout} onChange={value => setCardDraft({
          ...cardDraft,
          layout: value
        })} options={[{
          value: 'rows',
          label: t('rows')
        }, {
          value: 'inline',
          label: t('inline')
        }]} />)}{field(t('background'), <ColorField value={cardDraft.colors.background} label={t('background')} onChange={value => setCardDraft({
          ...cardDraft,
          colors: {
            ...cardDraft.colors,
            background: value
          }
        })} />)}{field(t('textColor'), <ColorField value={cardDraft.colors.text} label={t('textColor')} onChange={value => setCardDraft({
          ...cardDraft,
          colors: {
            ...cardDraft.colors,
            text: value
          }
        })} />)}<div className="dsh-ip-hint" style={{
          gridColumn: '1 / -1'
        }}>{`${t('shownMetrics')} · ${t('pickMetrics')}`}</div>{defs.length === 0 ? <div className="dsh-ip-inline" style={{
          gridColumn: '1 / -1',
          gap: 8,
          flexWrap: 'wrap'
        }}><span className="dsh-ip-hint">{t('noMetrics')}</span><button type="button" className="dsh-ip-btn" onClick={() => {
            setCardDraft(null);
            onNavigate('metrics', 'create');
          }}>{`+ ${t('newMetric')}`}</button></div> : <div className="dsh-ip-picker" style={{
          gridColumn: '1 / -1'
        }}>{defs.map(def => {
            const checked = cardDraft.metrics.includes(def.id);
            const full = cardDraft.metrics.length >= 4;
            return <label key={def.id} className="dsh-ip-pick" data-checked={checked} style={!checked && full ? {
              opacity: 0.45,
              cursor: 'not-allowed'
            } : undefined}><input type="checkbox" checked={checked} disabled={!checked && full} onChange={event => {
                const next = event.target.checked ? [...cardDraft.metrics, def.id] : cardDraft.metrics.filter(id => id !== def.id);
                setCardDraft({
                  ...cardDraft,
                  metrics: next
                });
              }} />{def.label}</label>;
          })}</div>}<div className="dsh-ip-preview" style={{
          gridColumn: '1 / -1'
        }}><span className="dsh-ip-hint">{`${t('preview')} · ${t('cardStyle')}`}</span><div className="dsh-ip-card" data-pill={cardDraft.layout === 'inline' || cardDraft.metrics.length === 1 ? 'true' : 'false'} aria-hidden="true" style={{
            pointerEvents: 'none',
            cursor: 'default',
            ...cardCustomStyle(cardDraft)
          }}>{cardDraft.metrics.length === 0 ? <span className="dsh-ip-hint">{t('emptyCardHint')}</span> : cardDraft.layout === 'inline' ? <span className="dsh-ip-inline">{cardDraft.metrics.map((id, index) => <React.Fragment key={id}>{index > 0 ? <span className="dsh-ip-sep">·</span> : null}<span className="dsh-ip-label">{labelOfMetric(id)}</span><span className="dsh-ip-value">{metricsById.get(id)?.text ?? '—'}</span></React.Fragment>)}</span> : cardDraft.metrics.map(id => <span key={id} className="dsh-ip-row"><span className="dsh-ip-label">{labelOfMetric(id)}</span><span className="dsh-ip-value">{metricsById.get(id)?.text ?? '—'}</span></span>)}</div></div><div className="dsh-ip-inline" style={{
          gridColumn: '1 / -1',
          justifyContent: 'flex-end'
        }}><button type="button" className="dsh-ip-btn" onClick={saveCard} disabled={cardDraft.metrics.length === 0 || cardDraft.metrics.length > 4}>{t('save')}</button><button type="button" className="dsh-ip-btn" onClick={() => setCardDraft(null)}>{t('cancel')}</button></div></div></div> : null}</section>;
}
