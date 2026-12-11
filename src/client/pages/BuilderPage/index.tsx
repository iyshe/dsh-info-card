/** Builder shell: tab selection, shared definitions load, error banner, cross-page intents. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useStore } from '../../app/hooks.ts';
import { makeT } from '../../app/i18n.ts';
import { Button, Space, Tabs } from '../../ui/arco.tsx';
import { CardsPage } from '../CardsPage/index.tsx';
import { MetricsPage } from '../MetricsPage/index.tsx';
import { SettingsPage } from '../SettingsPage/index.tsx';
const TAB_KEYS = ['metrics', 'cards', 'general'];
export function BuilderSection({
  ctx,
  store,
  full = false
}) {
  const state = useStore(store);
  const active = useLocale(ctx);
  const t = useMemo(() => makeT(active), [active]);
  const [tab, setTab] = useState('metrics');
  const [intent, setIntent] = useState(null);
  const [formError, setFormError] = useState(null);
  useEffect(() => {
    void store.loadDefinitions().catch(error => setFormError(error));
  }, [store]);
  const definitions = state.definitions;
  if (definitions === null) {
    return <div className="dsh-ip-builder"><div className="dsh-ip-hint">{t('loading')}</div></div>;
  }
  const layout = state.layout;
  const navigate = (nextTab: string, action?: string) => {
    setTab(nextTab);
    if (action !== undefined) setIntent({
      tab: nextTab,
      action,
      nonce: Date.now()
    });
  };
  const consumeIntent = () => setIntent(null);
  const tabLabel = key => key === 'metrics' ? t('mainTab') : key === 'cards' ? t('cardsTab') : t('settingsTab');
  const actions = <Space size={8}><Button size="small" onClick={() => navigate('metrics', 'create')}>{`+ ${t('newMetric')}`}</Button><Button size="small" disabled={layout === null} onClick={() => navigate('cards', 'create')}>{`+ ${t('newCard')}`}</Button></Space>;
  return <div className={`dsh-ip-builder${full ? ' dsh-ip-builder-full' : ''}`}><Tabs className="dsh-ip-builder-tabs" activeTab={tab} onChange={key => navigate(key)} type="text" extra={actions} lazyload destroyOnHide={false}>{TAB_KEYS.map(key => <Tabs.TabPane key={key} title={tabLabel(key)}>{key === 'metrics' ? <MetricsPage ctx={ctx} store={store} definitions={definitions} state={state} active={active} t={t} intent={intent} onIntentHandled={consumeIntent} error={formError} onError={setFormError} /> : key === 'cards' ? <CardsPage ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} intent={intent} onIntentHandled={consumeIntent} onNavigate={navigate} onError={setFormError} /> : <SettingsPage store={store} definitions={definitions} state={state} t={t} setFormError={setFormError} />}</Tabs.TabPane>)}</Tabs>{formError ? <div className="dsh-ip-banner">{`${formError.code ?? ''} ${formError.message ?? ''}`}</div> : null}</div>;
}