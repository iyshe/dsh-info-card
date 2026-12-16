/** Card editor dialog: content rows, appearance, size and a live preview. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Button, ColorPicker, Input, InputNumber, Modal, Select, Space, Switch } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { cardAnchor, effectiveAnchor, FLOATING_ZONES } from '../../app/constants.ts';
import { cardRows } from '../../app/cards.ts';
import { MAX_CELLS, MAX_CELLS_PER_ROW, MAX_ROWS, addCell, addRow, emptyRow, isComplete, moveRow, removeCell, removeRow, setCellLabel, setCellLayout, setCellMetric, totalCells, trimmedRows } from '../../app/card-editor.ts';
import { PLACEMENT_TOKENS, describePreset, presetFor } from '../../app/placement-presets.ts';
import { colorValueOrEmpty } from '../style.ts';
import { CardPreview } from '../CardPreview/index.tsx';
import { MetaModal } from '../MetaModal/index.tsx';
import { MetadataSelect } from '../MetadataSelect/index.tsx';
import css from './index.module.css';

function draftOf(card) {
  if (card === undefined || card === null) {
    return {
      id: undefined,
      rows: [emptyRow()],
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
      bare: false,
      compact: false,
      hidden: false,
      anchor: {
        kind: 'floating',
        edge: undefined,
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
  const rows = cardRows(card);
  return {
    id: card.id,
    rows: rows.length === 0 ? [emptyRow()] : rows,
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
    bare: card.bare === true,
    compact: card.compact === true,
    hidden: card.hidden === true,
    anchor: {
      kind: anchor.kind,
      edge: anchor.kind === 'edge' ? anchor.edge : undefined,
      zone: anchor.kind === 'floating' ? anchor.zone : FLOATING_ZONES.includes(card.zone) ? card.zone : 'top-right',
      slot: anchor.kind === 'slot' ? anchor.slot : 'shell.bottom',
      fallback: anchor.kind === 'slot' ? anchor.fallback ?? 'hide' : 'hide',
      order: anchor.kind === 'slot' ? anchor.order ?? 0 : 0,
      x: anchor.kind === 'free' || anchor.kind === 'edge' ? anchor.x : 120,
      y: anchor.kind === 'free' || anchor.kind === 'edge' ? anchor.y : 96
    }
  };
}

export function IconButton({
  label,
  disabled = false,
  onClick,
  children
}) {
  return <Button type="text" size="mini" className={css.iconbtn} aria-label={label} title={label} disabled={disabled} onClick={onClick}>{children}</Button>;
}

const ARROW_UP = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 7.5 6 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const ARROW_DOWN = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;
const LAYOUT_INLINE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 3v6M8.5 3v6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
const LAYOUT_STACKED = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5h6M3 7.5h6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;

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
  const rows = draft.rows ?? [];
  const cellCount = totalCells(rows);
  const metricsById = new Map<string, any>((state.snapshot?.metrics ?? []).map(metric => [metric.id, metric]));
  const defsById = new Map<string, any>(defs.map(def => [def.id, def]));
  const previewMetrics = rows.flatMap(row => row.cells.map(cell => {
    const metric = metricsById.get(cell.metric);
    const def = defsById.get(cell.metric);
    if (metric !== undefined) return metric;
    return {
      id: cell.metric,
      label: def?.label ?? cell.metric,
      status: 'loading',
      display: def?.display ?? {
        type: 'text'
      }
    };
  }));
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
    } : draft.anchor.kind === 'edge' ? (
      draft.anchor.edge === 'left' || draft.anchor.edge === 'right'
        ? { kind: 'edge', edge: draft.anchor.edge, y: Number(draft.anchor.y) || 0 }
        : { kind: 'edge', edge: draft.anchor.edge, x: Number(draft.anchor.x) || 0 }
    ) : {
      kind: 'floating',
      zone: draft.anchor.zone
    };
    const next = {
      id: draft.id ?? `c${Date.now().toString(36).slice(-6)}`,
      zone: anchor.kind === 'floating' ? anchor.zone : FLOATING_ZONES.includes(draft.zone) ? draft.zone : 'top-right',
      rows: trimmedRows(rows),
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
      bare: draft.bare === true,
      compact: draft.compact === true,
      hidden: draft.hidden === true,
      anchor
    };
    store.mutateLayout(current => {
      const cards = draft.id === undefined
        ? current.cards.some(entry => entry.id === next.id)
          ? current.cards.map(entry => entry.id === next.id ? next : entry)
          : [...current.cards, next]
        : current.cards.map(entry => entry.id === draft.id ? next : entry);
      return { ...current, cards };
    });
    onSaved();
  };
  const setRows = nextRows => set({
    rows: nextRows
  });
  const setCell = (rowIndex, cellIndex, metric) => setRows(setCellMetric(rows, rowIndex, cellIndex, metric));
  const setCellLabelValue = (rowIndex, cellIndex, label) => setRows(setCellLabel(rows, rowIndex, cellIndex, label));
  const toggleCellLayout = (rowIndex, cellIndex) => {
    const current = rows[rowIndex]?.cells[cellIndex]?.contentLayout === 'stacked' ? 'stacked' : 'inline';
    setRows(setCellLayout(rows, rowIndex, cellIndex, current === 'stacked' ? 'inline' : 'stacked'));
  };
  const handleAddCell = rowIndex => setRows(addCell(rows, rowIndex));
  const handleRemoveCell = (rowIndex, cellIndex) => setRows(removeCell(rows, rowIndex, cellIndex));
  const handleAddRow = () => setRows(addRow(rows));
  const handleRemoveRow = rowIndex => setRows(removeRow(rows, rowIndex));
  const handleMoveRow = (rowIndex, delta) => setRows(moveRow(rows, rowIndex, delta));
  const incomplete = !isComplete(rows);
  const title = editing ? t('editCard') : t('cardCreateTitle');
  const widthUnit = draft.width?.unit ?? 'auto';
  const heightUnit = draft.height?.unit ?? 'auto';
  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" disabled={incomplete} onClick={saveCard}>{t('save')}</Button></Space>} />} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid columns={1}><Field label={t('cardTitle')} help={t('helpCardTitle')}><Input size="small" value={draft.label} maxLength={40} onChange={value => set({
        label: value
      })} /></Field></FieldGrid></DialogSection><DialogSection title={t('sectionContent')} hint={`${cellCount} / ${MAX_CELLS}`}>{defs.length === 0 ? <div className={css.empty}><span>{t('noMetrics')}</span><Button size="small" onClick={() => setMetaOpen(true)}>{`+ ${t('newMetric')}`}</Button></div> : <div className={css.rows}>{rows.map((row, rowIndex) => <div key={rowIndex} className={css.rowcard}><span className={css.rowindex}>{rowIndex + 1}</span><div className={css.cells}>{row.cells.map((cell, cellIndex) => {
        const stacked = cell.contentLayout === 'stacked';
        const nextLayout = stacked ? 'inline' : 'stacked';
        const layoutLabel = `${t('contentLayout')}: ${t(stacked ? 'contentLayoutStacked' : 'contentLayoutInline')} → ${t(nextLayout === 'stacked' ? 'contentLayoutStacked' : 'contentLayoutInline')}`;
        const fallbackLabel = metricsById.get(cell.metric)?.label ?? defsById.get(cell.metric)?.label ?? cell.metric ?? '';
        const labelPlaceholder = fallbackLabel === '' ? t('cellLabelEmptyPlaceholder') : `${t('cellLabelFallback')}${fallbackLabel}`;
        return <span key={cellIndex} className={css.cellchip}><span className={css.cellhead}><span className={css.cellfield}><span className={css.cellfieldlabel}>{t('metrics')}</span><MetadataSelect size="small" value={cell.metric} defs={defs} platforms={definitions.platforms ?? definitions.presets ?? []} active={active} t={t} placeholder={t('chooseMetadata')} onChange={value => setCell(rowIndex, cellIndex, value)} /></span><IconButton label={layoutLabel} onClick={() => toggleCellLayout(rowIndex, cellIndex)}>{stacked ? LAYOUT_STACKED : LAYOUT_INLINE}</IconButton><IconButton label={t('removeCell')} onClick={() => handleRemoveCell(rowIndex, cellIndex)}>{CLOSE}</IconButton></span><span className={css.cellfield}><span className={css.cellfieldlabel}>{t('cellLabel')}</span><Input size="small" className={css.celllabel} value={cell.label ?? ''} maxLength={40} aria-label={t('cellLabel')} placeholder={labelPlaceholder} onChange={value => setCellLabelValue(rowIndex, cellIndex, value)} /></span></span>;
      })}<Button type="dashed" size="mini" className={css.addchip} disabled={row.cells.length >= MAX_CELLS_PER_ROW || cellCount >= MAX_CELLS} onClick={() => handleAddCell(rowIndex)}>{`+ ${t('addCell')}`}</Button></div><span className={css.rowtools}><IconButton label={t('moveRowUp')} disabled={rowIndex === 0} onClick={() => handleMoveRow(rowIndex, -1)}>{ARROW_UP}</IconButton><IconButton label={t('moveRowDown')} disabled={rowIndex === rows.length - 1} onClick={() => handleMoveRow(rowIndex, 1)}>{ARROW_DOWN}</IconButton><IconButton label={t('removeRow')} onClick={() => handleRemoveRow(rowIndex)}>{CLOSE}</IconButton></span></div>)}<Button type="dashed" long className={css.addrow} disabled={rows.length >= MAX_ROWS} onClick={handleAddRow}>{`+ ${t('addRow')}`}</Button>{incomplete ? <span className={css.incomplete}>{t('incompleteCells')}</span> : null}</div>}</DialogSection><DialogSection title={t('sectionAppearance')}><FieldGrid><Field label={t('hideBackground')} help={t('helpHideBackground')}><Switch size="small" aria-label={t('hideBackground')} checked={draft.bare === true} onChange={checked => set({
        bare: checked === true
      })} /></Field><Field label={t('compactMode')} help={t('helpCompactMode')}><Switch size="small" aria-label={t('compactMode')} checked={draft.compact === true} onChange={checked => set({
        compact: checked === true
      })} /></Field><Field label={t('background')} help={t('helpCardBackground')}><ColorPicker size="small" disabled={draft.bare === true} value={draft.colors.background || undefined} onChange={value => setColors({
        background: colorValueOrEmpty(value)
      })} /><Button size="small" disabled={draft.bare === true} onClick={() => setColors({
        background: ''
      })}>{t('followTheme')}</Button></Field><Field label={t('textColor')} help={t('helpCardTextColor')}><ColorPicker size="small" value={draft.colors.text || undefined} onChange={value => setColors({
        text: colorValueOrEmpty(value)
      })} /><Button size="small" onClick={() => setColors({
        text: ''
      })}>{t('followTheme')}</Button></Field></FieldGrid></DialogSection><DialogSection title={t('sectionSize')}><FieldGrid><Field label={t('width')} help={t('helpCardWidth')}><Select size="small" style={{
        width: 96
      }} value={widthUnit} onChange={value => setWidth({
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
      }]} /><InputNumber size="small" style={{
        width: 96
      }} min={widthUnit === '%' ? 5 : 24} max={widthUnit === '%' ? 100 : 1600} disabled={widthUnit === 'auto'} value={draft.width?.value} onChange={value => setWidth({
        value
      })} /></Field><Field label={t('height')} help={t('helpCardHeight')}><Select size="small" style={{
        width: 96
      }} value={heightUnit} onChange={value => setHeight({
        unit: value
      })} options={[{
        value: 'auto',
        label: t('heightAuto')
      }, {
        value: 'px',
        label: t('heightPx')
      }]} /><InputNumber size="small" style={{
        width: 96
      }} min={40} max={800} disabled={heightUnit === 'auto'} value={draft.height?.value} onChange={value => setHeight({
        value
      })} /></Field><Field label={t('autoPreset')} wide help={t('helpCardAuto')}><span className={css.note}>{describePreset(previewPreset, t, {
        width: widthUnit === 'auto',
        height: heightUnit === 'auto'
      })}</span></Field></FieldGrid></DialogSection><DialogSection title={t('preview')} hint={t('cardStyle')}><div className={css.preview}><CardPreview card={draft} metrics={previewMetrics} emptyHint={t('emptyCardHint')} preset={previewPreset} referenceWidth={PLACEMENT_TOKENS.previewWidth} t={t} now={Date.now()} /></div></DialogSection></div>{metaOpen ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} state={state} def={null} onClose={() => setMetaOpen(false)} onSaved={() => setMetaOpen(false)} onError={onError} error={null} /> : null}</Modal>;
}
