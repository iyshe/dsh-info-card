/** Card editor dialog: label, layout, colours, size, metadata picker and preview. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Button, Checkbox, ColorPicker, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { field } from '../../ui/controls.tsx';
import { cardAnchor, effectiveAnchor, FLOATING_ZONES } from '../../app/constants.ts';
import { PLACEMENT_TOKENS, describePreset, presetFor } from '../../app/placement-presets.ts';
import { colorValueOrEmpty } from '../style.ts';
import { CardPreview } from '../CardPreview/index.tsx';
import { MetaModal } from '../MetaModal/index.tsx';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

const MAX_METRICS = 4;

function draftOf(card) {
  if (card === undefined || card === null) {
    return {
      id: undefined,
      metrics: [],
      layout: 'rows',
      label: '',
      zone: 'top-right',
      width: {
        unit: 'auto',
        value: 240
      },
      height: {
        unit: 'auto',
        value: 96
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
        zone: 'top-right',
        slot: 'shell.bottom',
        fallback: 'hide',
        order: 0,
        x: 120,
        y: 96
      }
    };
  }
  const anchor = cardAnchor(card);
  return {
    id: card.id,
    metrics: [...card.metrics],
    layout: card.layout,
    label: card.label ?? '',
    zone: card.zone,
    width: card.width ?? {
      unit: 'auto',
      value: 240
    },
    height: card.height ?? {
      unit: 'auto',
      value: 96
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
  };
}

export function CardModal({
  ctx,
  store,
  definitions,
  state,
  t,
  active,
  card,
  onClose,
  onSaved,
  onError
}) {
  const editing = card !== undefined && card !== null;
  const layout = state.layout;
  const defs = definitions.defs ?? [];
  const [draft, setDraft] = useState(() => draftOf(card));
  const initial = useRef(JSON.stringify(draft));
  const [metaOpen, setMetaOpen] = useState(false);
  const dirty = () => JSON.stringify(draft) !== initial.current;
  const set = patch => setDraft({
    ...draft,
    ...patch
  });
  const setColors = patch => setDraft({
    ...draft,
    colors: {
      ...draft.colors,
      ...patch
    }
  });
  const setWidth = patch => setDraft({
    ...draft,
    width: {
      ...(draft.width ?? {
        unit: 'auto',
        value: 240
      }),
      ...patch
    }
  });
  const setHeight = patch => setDraft({
    ...draft,
    height: {
      ...(draft.height ?? {
        unit: 'auto',
        value: 96
      }),
      ...patch
    }
  });
  const metricsById = new Map<string, any>((state.snapshot?.metrics ?? []).map(metric => [metric.id, metric]));
  const labelsById = new Map<string, any>(defs.map(def => [def.id, def.label]));
  const previewMetrics = draft.metrics.map(id => {
    const metric = metricsById.get(id);
    return metric === undefined ? {
      label: labelsById.get(id) ?? id,
      text: '—'
    } : {
      label: labelsById.get(id) ?? metric.label,
      text: metric.text
    };
  });
  const previewPreset = presetFor(effectiveAnchor({ anchor: draft.anchor, zone: draft.zone }, state?.slotLive), { wide: true });
  const nextSlotOrder = slot => {
    const orders = (layout?.cards ?? []).map(cardAnchor).filter(anchor => anchor.kind === 'slot' && anchor.slot === slot).map(anchor => anchor.order ?? 0);
    return orders.length === 0 ? 0 : Math.max(...orders) + 1;
  };
  const requestClose = () => {
    if (!dirty()) {
      onClose();
      return;
    }
    Modal.confirm({
      title: t('discardTitle'),
      content: t('discardContent'),
      okText: t('discardOk'),
      cancelText: t('keepEditing'),
      onOk: () => onClose(),
      ...popupProps()
    });
  };
  const saveCard = () => {
    if (store.getSnapshot().layout === null) return;
    const anchor = draft.anchor.kind === 'slot' ? {
      kind: 'slot',
      slot: draft.anchor.slot,
      order: draft.id === undefined ? nextSlotOrder(draft.anchor.slot) : draft.anchor.order ?? 0,
      fallback: draft.anchor.fallback ?? 'hide'
    } : draft.anchor.kind === 'free' ? {
      kind: 'free',
      x: Number(draft.anchor.x) || 0,
      y: Number(draft.anchor.y) || 0
    } : {
      kind: 'floating',
      zone: draft.anchor.zone
    };
    const next = {
      id: draft.id ?? `c${Date.now().toString(36).slice(-6)}`,
      zone: anchor.kind === 'floating' ? anchor.zone : FLOATING_ZONES.includes(draft.zone) ? draft.zone : 'top-right',
      metrics: draft.metrics,
      layout: draft.layout,
      label: draft.label.trim() === '' ? null : draft.label.trim(),
      width: {
        unit: draft.width?.unit ?? 'auto',
        value: Number(draft.width?.value) || 240
      },
      height: {
        unit: draft.height?.unit ?? 'auto',
        value: Number(draft.height?.value) || 96
      },
      align: {
        horizontal: draft.align?.horizontal ?? 'left',
        vertical: draft.align?.vertical ?? 'top'
      },
      colors: {
        background: colorValueOrEmpty(draft.colors?.background),
        text: colorValueOrEmpty(draft.colors?.text)
      },
      hidden: draft.hidden === true,
      anchor
    };
    store.mutateLayout(current => ({
      ...current,
      cards: draft.id === undefined ? [...current.cards, next] : current.cards.map(entry => entry.id === draft.id ? next : entry)
    }));
    onSaved();
  };
  const pickMetric = (id, checked) => set({
    metrics: checked ? [...draft.metrics, id] : draft.metrics.filter(entry => entry !== id)
  });
  const title = editing ? t('editCard') : t('cardCreateTitle');
  const widthUnit = draft.width?.unit ?? 'auto';
  const heightUnit = draft.height?.unit ?? 'auto';
  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(720px, calc(100vw - 48px))'
  }} footer={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" disabled={draft.metrics.length === 0 || draft.metrics.length > MAX_METRICS} onClick={saveCard}>{t('save')}</Button></Space>} {...popupProps()}><div className={kit.form}>{field(t('label'), <Input size="small" value={draft.label} maxLength={40} onChange={value => set({
        label: value
      })} />)}{field(t('layout'), <Select size="small" value={draft.layout} onChange={value => set({
        layout: value
      })} options={[{
        value: 'rows',
        label: t('rows')
      }, {
        value: 'inline',
        label: t('inline')
      }]} />)}{field(t('background'), <Space size={6}><ColorPicker size="small" value={draft.colors.background || undefined} onChange={value => setColors({
        background: colorValueOrEmpty(value)
      })} /><Button size="small" onClick={() => setColors({
        background: ''
      })}>{t('followTheme')}</Button></Space>)}{field(t('textColor'), <Space size={6}><ColorPicker size="small" value={draft.colors.text || undefined} onChange={value => setColors({
        text: colorValueOrEmpty(value)
      })} /><Button size="small" onClick={() => setColors({
        text: ''
      })}>{t('followTheme')}</Button></Space>)}{field(t('width'), <Space size={6}><Select size="small" value={widthUnit} onChange={value => setWidth({
        unit: value
      })} options={[{
        value: 'auto',
        label: t('widthAuto')
      }, {
        value: 'px',
        label: t('widthPx')
      }, {
        value: '%',
        label: t('widthPercent')
      }]} /><InputNumber size="small" min={widthUnit === '%' ? 5 : 24} max={widthUnit === '%' ? 100 : 1600} disabled={widthUnit === 'auto'} value={draft.width?.value} onChange={value => setWidth({
        value
      })} /></Space>)}{field(t('height'), <Space size={6}><Select size="small" value={heightUnit} onChange={value => setHeight({
        unit: value
      })} options={[{
        value: 'auto',
        label: t('heightAuto')
      }, {
        value: 'px',
        label: t('heightPx')
      }]} /><InputNumber size="small" min={40} max={800} disabled={heightUnit === 'auto'} value={draft.height?.value} onChange={value => setHeight({
        value
      })} /></Space>)}{widthUnit === 'auto' || heightUnit === 'auto' ? <div className={kit.hint} style={{
        gridColumn: '1 / -1'
      }}>{describePreset(previewPreset, t, {
          width: widthUnit === 'auto',
          height: heightUnit === 'auto'
        })}</div> : null}<div className={kit.hint} style={{
        gridColumn: '1 / -1'
      }}>{`${t('shownMetrics')} · ${t('pickMetrics')}`}</div>{defs.length === 0 ? <div className={kit.inline} style={{
        gridColumn: '1 / -1',
        gap: 8,
        flexWrap: 'wrap'
      }}><span className={kit.hint}>{t('noMetrics')}</span><Button size="small" onClick={() => setMetaOpen(true)}>{`+ ${t('newMetric')}`}</Button></div> : <div  style={{
        gridColumn: '1 / -1'
      }}>{defs.map(def => {
        const checked = draft.metrics.includes(def.id);
        const full = draft.metrics.length >= MAX_METRICS;
        return <Checkbox key={def.id} checked={checked} disabled={!checked && full} onChange={checkedNow => pickMetric(def.id, checkedNow)}>{def.label}</Checkbox>;
      })}</div>}<div className={css.preview} style={{
        gridColumn: '1 / -1'
      }}><span className={kit.hint}>{`${t('preview')} · ${t('cardStyle')}`}</span><CardPreview card={draft} metrics={previewMetrics} emptyHint={t('emptyCardHint')} preset={previewPreset} referenceWidth={PLACEMENT_TOKENS.previewWidth} /></div></div>{metaOpen ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} def={null} onClose={() => setMetaOpen(false)} onSaved={() => setMetaOpen(false)} onError={onError} error={null} /> : null}</Modal>;
}