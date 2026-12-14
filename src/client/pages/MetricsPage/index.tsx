/** Metadata library page: user rows, the read-only built-in group, and the editor dialog. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { statusLabel } from '../../app/i18n.ts';
import { attentionDefs, isRowActivation, statusTone } from '../../app/format.ts';
import { metricIdsOf } from '../../app/cards.ts';
import { localized } from '../../app/platform.ts';
import { RowMenu, StateDot } from '../../components/PageParts/index.tsx';
import { MetaModal } from '../../components/MetaModal/index.tsx';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
/** The built-in catalog group: collapsed by default, read-only rows, its own failure count. */
export function BuiltinGroup({
  defs,
  attention,
  open,
  onToggle,
  t,
  renderRow
}) {
  return <div className={css.group}><button type="button" className={css.grouphead} aria-expanded={open} onClick={onToggle}><span className={css.chevron} aria-hidden="true">{open ? '\u25be' : '\u25b8'}</span><span className={css.grouptitle}>{t('builtinGroup')}</span><span className={css.groupcount}>{defs.length}</span>{attention === 0 ? null : <span className={css.groupattention}>{`${attention} ${t('summaryAttention')}`}</span>}<span className={css.lockhint}>{t('lockedHint')}</span></button>{open ? <ul className={css.rows}>{defs.map(def => renderRow(def, true))}</ul> : null}</div>;
}
export function MetricsPage({
  ctx,
  store,
  definitions,
  state,
  active,
  t,
  intent,
  onIntentHandled,
  error,
  onError,
  attentionOnly = false,
  onShowAll = () => {}
}) {
  const [modal, setModal] = useState(null);
  const [builtinOpen, setBuiltinOpen] = useState(false);
  const defs = definitions.defs ?? [];
  const references = definitions.references ?? {};
  const userDefs = useMemo(() => defs.filter(def => def.locked !== true), [defs]);
  const builtinDefs = useMemo(() => defs.filter(def => def.locked === true), [defs]);
  const layout = state.layout;
  const snapshot = state.snapshot;
  const metrics = snapshot?.metrics ?? [];
  const statusOf = id => metrics.find(metric => metric.id === id)?.status;
  const cardsWithMetric = id => (layout?.cards ?? []).filter(card => metricIdsOf(card).includes(id)).length;
  const visible = useMemo(() => attentionOnly ? attentionDefs(userDefs, snapshot) : userDefs, [attentionOnly, userDefs, snapshot]);
  const builtinAttention = useMemo(() => attentionDefs(builtinDefs, snapshot).length, [builtinDefs, snapshot]);
  const platformsById = useMemo(() => new Map<string, any>((definitions.platforms ?? definitions.presets ?? []).map((platform: any): [string, any] => [platform.id, platform])), [definitions]);
  const metaOf = def => {
    const platform = platformsById.get(def.preset);
    const platformLabel = localized(platform?.label, active) || def.preset;
    if (def.interface === undefined || def.interface === null) return platformLabel;
    const entry = (platform?.interfaces ?? []).find(item => item.id === def.interface);
    return `${platformLabel} · ${localized(entry?.label, active) || def.interface}`;
  };
  const openCreate = () => {
    onError(null);
    setModal({
      def: null
    });
  };
  const openEdit = def => {
    onError(null);
    setModal({
      def
    });
  };
  const closeModal = () => setModal(null);
  const removeDef = async id => {
    try {
      await store.call('delete', {
        id
      });
      await store.loadDefinitions();
      await store.loadSnapshot('snapshot');
    } catch (failure) {
      onError(failure);
    }
  };
  const renderRow = (def, locked) => {
    const tone = statusTone(statusOf(def.id));
    const meta = metaOf(def);
    const body = <><StateDot tone={tone} /><span className={css.rowmain}><span className={css.rowtitle}>{def.label}</span><span className={css.rowmeta}>{meta}</span></span><span className={css.rowstate} data-tone={tone}>{statusLabel(t, statusOf(def.id))}</span><span className={css.rowrefs}>{`${cardsWithMetric(def.id)} ${t('summaryCards')} · ${references[def.id] ?? 0} ${t('summaryRefs')}`}</span></>;
    return <li key={def.id} className={css.row}>{locked ? <div className={css.rowbtn} data-locked="true" tabIndex={0} aria-label={def.label}>{body}</div> : <div role="button" tabIndex={0} className={css.rowbtn} aria-label={`${def.label} ${t('modeEdit')}`} onClick={() => openEdit(def)} onKeyDown={event => {
      if (isRowActivation(event.key)) {
        event.preventDefault();
        openEdit(def);
      }
    }}>{body}</div>}{locked ? null : <div className={css.rowactions}><RowMenu label={t('rowActions')} t={t} items={[{
        key: 'edit',
        label: t('modeEdit'),
        onSelect: () => openEdit(def)
      }, {
        key: 'remove',
        label: t('remove'),
        confirm: {
          title: t('deleteMetricTitle'),
          content: `${t('deleteConfirm')} ${t('affectedCards')}: ${cardsWithMetric(def.id)} · ${t('affectedRefs')}: ${references[def.id] ?? 0}`,
          onOk: () => removeDef(def.id)
        }
      }]} /></div>}</li>;
  };
  useEffect(() => {
    if (intent?.tab === 'metrics' && intent.action === 'create') {
      openCreate();
      onIntentHandled();
    }
  }, [intent]);
  return <section className={chrome.pane}>{builtinDefs.length > 0 && !attentionOnly ? <BuiltinGroup defs={builtinDefs} attention={builtinAttention} open={builtinOpen} onToggle={() => setBuiltinOpen(value => !value)} t={t} renderRow={renderRow} /> : null}{visible.length === 0 ? <div className={chrome.empty}><p className={chrome.emptytext}>{attentionOnly ? t('noAttention') : t('noMetrics')}</p>{attentionOnly ? <button type="button" className={chrome.action} data-variant="ghost" onClick={onShowAll}>{t('showAll')}</button> : <button type="button" className={chrome.action} data-variant="primary" onClick={openCreate}>{`+ ${t('newMetric')}`}</button>}</div> : <ul className={css.rows}>{visible.map(def => renderRow(def, false))}</ul>}{modal !== null ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} state={state} def={modal.def} onClose={closeModal} onSaved={closeModal} onError={onError} error={error} /> : null}</section>;
}
