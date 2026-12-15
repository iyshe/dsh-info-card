/** Metadata library page: user rows, the read-only built-in group, and the editor dialog. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { statusLabel } from '../../app/i18n.ts';
import { attentionDefs, isRowActivation, statusTone } from '../../app/format.ts';
import { metricIdsOf } from '../../app/cards.ts';
import { metadataSourceOf } from '../../app/platform.ts';
import { Button, Empty, List } from '../../ui/arco.tsx';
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
  return <div className={css.group}><Button type="text" size="small" className={css.grouphead} aria-expanded={open} onClick={onToggle}><span className={css.chevron} aria-hidden="true">{open ? '\u25be' : '\u25b8'}</span><span className={css.grouptitle}>{t('builtinGroup')}</span><span className={css.groupcount}>{defs.length}</span>{attention === 0 ? null : <span className={css.groupattention}>{`${attention} ${t('summaryAttention')}`}</span>}<span className={css.lockhint}>{t('lockedHint')}</span></Button>{open ? <List className={css.rows} split={false} bordered={false}>{defs.map(def => renderRow(def, true))}</List> : null}</div>;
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
  const metaOf = def => metadataSourceOf(def, definitions.platforms ?? [], active);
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
    const body = <><StateDot tone={tone} /><span className={css.rowmain}><span className={css.rowtitle}>{def.label}</span><span className={css.rowmeta}>{meta}</span></span><span className={css.rowstate} data-tone={tone}>{statusLabel(t, statusOf(def.id))}</span><span className={css.rowrefs}>{`${cardsWithMetric(def.id)} ${t('summaryCards')}`}</span></>;
    return <List.Item key={def.id} className={css.row} data-row="">{locked ? <div className={css.rowbtn} data-locked="true" tabIndex={0} aria-label={def.label}>{body}</div> : <div role="button" tabIndex={0} className={css.rowbtn} aria-label={`${def.label} ${t('modeEdit')}`} onClick={() => openEdit(def)} onKeyDown={event => {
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
          content: `${t('deleteConfirm')} ${t('affectedCards')}: ${cardsWithMetric(def.id)}`,
          onOk: () => removeDef(def.id)
        }
      }]} /></div>}</List.Item>;
  };
  useEffect(() => {
    if (intent?.tab === 'metrics' && intent.action === 'create') {
      openCreate();
      onIntentHandled();
    }
  }, [intent]);
  const emptyTitle = attentionOnly ? t('noAttention') : t('noMetrics');
  return <section className={chrome.pane}>{builtinDefs.length > 0 && !attentionOnly ? <BuiltinGroup defs={builtinDefs} attention={builtinAttention} open={builtinOpen} onToggle={() => setBuiltinOpen(value => !value)} t={t} renderRow={renderRow} /> : null}{visible.length === 0 ? <div className={chrome.empty}><Empty description={emptyTitle} />{attentionOnly ? <Button size="small" type="secondary" onClick={onShowAll}>{t('showAll')}</Button> : <Button size="small" type="primary" onClick={openCreate}>{`+ ${t('newMetric')}`}</Button>}</div> : <List className={css.rows} split={false} bordered={false}>{visible.map(def => renderRow(def, false))}</List>}{modal !== null ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} state={state} def={modal.def} onClose={closeModal} onSaved={closeModal} onError={onError} error={error} /> : null}</section>;
}
