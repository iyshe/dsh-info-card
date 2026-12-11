/** Metadata library page: the row list, row actions, and the editor dialog. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { statusLabel } from '../../app/i18n.ts';
import { attentionDefs, isRowActivation, statusTone } from '../../app/format.ts';
import { RowMenu, StateDot } from '../../components/PageParts/index.tsx';
import { MetaModal } from '../../components/MetaModal/index.tsx';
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
  const cardsWithMetric = id => (layout?.cards ?? []).filter(card => card.metrics.includes(id)).length;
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
  return <section className="dsh-ip-pg-pane">{visible.length === 0 ? <div className="dsh-ip-pg-empty"><p className="dsh-ip-pg-emptytext">{attentionOnly ? t('noAttention') : t('noMetrics')}</p>{attentionOnly ? <button type="button" className="dsh-ip-pg-action" data-variant="ghost" onClick={onShowAll}>{t('showAll')}</button> : <button type="button" className="dsh-ip-pg-action" data-variant="primary" onClick={openCreate}>{`+ ${t('newMetric')}`}</button>}</div> : <ul className="dsh-ip-pg-rows">{visible.map(def => {
    const tone = statusTone(statusOf(def.id));
    const meta = `${def.preset}${def.interface ? ` · ${def.interface}` : ''}`;
    return <li key={def.id} className="dsh-ip-pg-row"><div role="button" tabIndex={0} className="dsh-ip-pg-rowbtn" aria-label={`${def.label} ${t('modeEdit')}`} onClick={() => openEdit(def)} onKeyDown={event => {
      if (isRowActivation(event.key)) {
        event.preventDefault();
        openEdit(def);
      }
    }}><StateDot tone={tone} /><span className="dsh-ip-pg-rowmain"><span className="dsh-ip-pg-rowtitle">{def.label}</span><span className="dsh-ip-pg-rowmeta">{meta}</span></span><span className="dsh-ip-pg-rowstate" data-tone={tone}>{statusLabel(t, statusOf(def.id))}</span><span className="dsh-ip-pg-rowrefs">{`${cardsWithMetric(def.id)} ${t('summaryCards')}`}</span></div><div className="dsh-ip-pg-rowactions"><RowMenu label={t('rowActions')} t={t} items={[{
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