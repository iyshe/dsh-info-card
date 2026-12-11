/** Metadata library page: the list, deletion, and the editor dialog. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Button, Popconfirm, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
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
  onError
}) {
  const [modal, setModal] = useState(null);
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const snapshot = state.snapshot;
  const metrics = snapshot?.metrics ?? [];
  const statusOf = id => metrics.find(metric => metric.id === id)?.status ?? 'idle';
  const cardsWithMetric = id => (layout?.cards ?? []).filter(card => card.metrics.includes(id)).length;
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
  const statusChip = status => <span className="dsh-ip-chip" data-status={status === 'ok' ? 'ok' : status === 'unconfigured' ? 'warn' : status === 'error' ? 'error' : 'idle'}>{status}</span>;
  return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><div><h3 className="dsh-ip-panel-title">{t('mainTab')}</h3><div className="dsh-ip-hint">{`${defs.length} ${t('metricCount')}`}</div></div><Button size="small" onClick={openCreate}>{`+ ${t('newMetric')}`}</Button></div>{defs.length === 0 ? <div className="dsh-ip-hint">{t('noMetrics')}</div> : null}<div className="dsh-ip-list">{defs.map(def => <div key={def.id} className="dsh-ip-listrow"><div className="dsh-ip-listmain"><span className="dsh-ip-strong">{def.label}</span><span className="dsh-ip-hint">{`${def.preset}${def.interface ? ` · ${def.interface}` : ''}`}</span></div>{statusChip(statusOf(def.id))}<span className="dsh-ip-hint">{`${cardsWithMetric(def.id)} ${t('cardsTab')}`}</span><div className="dsh-ip-listactions"><Space size={6}><Button size="small" onClick={() => openEdit(def)}>{t('modeEdit')}</Button><Popconfirm title={t('deleteMetricTitle')} content={`${t('deleteConfirm')} ${t('affectedCards')}: ${cardsWithMetric(def.id)}`} okText={t('remove')} cancelText={t('cancel')} onOk={() => removeDef(def.id)} {...popupProps()}><Button size="small" status="danger">{t('remove')}</Button></Popconfirm></Space></div></div>)}</div>{modal !== null ? <MetaModal ctx={ctx} store={store} t={t} active={active} definitions={definitions} def={modal.def} onClose={closeModal} onSaved={closeModal} onError={onError} error={error} /> : null}</section>;
}