/** Metadata library page: the row list, row actions, and the editor dialog. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { statusLabel } from '../../app/i18n.ts';
import { attentionDefs, isRowActivation, statusTone } from '../../app/format.ts';
import { metricIdsOf } from '../../app/cards.ts';
import { RowMenu, StateDot } from '../../components/PageParts/index.tsx';
import { MetaModal } from '../../components/MetaModal/index.tsx';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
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
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const snapshot = state.snapshot;
  const metrics = snapshot?.metrics ?? [];
  const statusOf = id => metrics.find(metric => metric.id === id)?.status;
  const cardsWithMetric = id => (layout?.cards ?? []).filter(card => metricIdsOf(card).includes(id)).length;
  const visible = useMemo(() => attentionOnly ? attentionDefs(defs, snapshot) : defs, [attentionOnly, defs, snapshot]);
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
  useEffect(() => {
    if (intent?.tab === 'metrics' && intent.action === 'create') {
      openCreate();
      onIntentHandled();
    }
  }, [intent]);
  return <section className={chrome.pane}>{visible.length === 0 ? <div className={chrome.empty}><p className={chrome.emptytext}>{attentionOnly ? t('noAttention') : t('noMetrics')}</p>{attentionOnly ? <button type="button" className={chrome.action} data-variant="ghost" onClick={onShowAll}>{t('showAll')}</button> : <button type="button" className={chrome.action} data-variant="primary" onClick={openCreate}>{`+ ${t('newMetric')}`}</button>}</div> : <ul className={css.rows}>{visible.map(def => {
    const tone = statusTone(statusOf(def.id));
    const meta = `${def.preset}${def.interface ? ` · ${def.interface}` : ''}`;
    return <li key={def.id} className={css.row}><div role="button" tabIndex={0} className={css.rowbtn} aria-label={`${def.label} ${t('modeEdit')}`} onClick={() => openEdit(def)} onKeyDown={event => {
      if (isRowActivation(event.key)) {
        event.preventDefault();
        openEdit(def);
      }
    }}><StateDot tone={tone} /><span className={css.rowmain}><span className={css.rowtitle}>{def.label}</span><span className={css.rowmeta}>{meta}</span></span><span className={css.rowstate} data-tone={tone}>{statusLabel(t, statusOf(def.id))}</span><span className={css.rowrefs}>{`${cardsWithMetric(def.id)} ${t('summaryCards')}`}</span></div><div className={css.rowactions}><RowMenu label={t('rowActions')} t={t} items={[{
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
        }]} /></div></li>;
  })}</ul>}{modal !== null ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} def={modal.def} onClose={closeModal} onSaved={closeModal} onError={onError} error={error} /> : null}</section>;
}