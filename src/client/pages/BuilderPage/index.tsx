/** Builder shell: tab selection, shared definitions load, error banner, cross-page intents. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useStore } from '../../app/hooks.ts';
import { makeT } from '../../app/i18n.ts';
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
  const [visited, setVisited] = useState(() => new Set(['metrics']));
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
    setVisited(previous => previous.has(nextTab) ? previous : new Set([...previous, nextTab]));
    if (action !== undefined) setIntent({
      tab: nextTab,
      action,
      nonce: Date.now()
    });
  };
  const consumeIntent = () => setIntent(null);
  const tabLabel = key => key === 'metrics' ? t('mainTab') : key === 'cards' ? t('cardsTab') : t('settingsTab');
  return <div className={`dsh-ip-builder${full ? ' dsh-ip-builder-full' : ''}`}><div className="dsh-ip-builderhead"><div className="dsh-ip-tabs" role="tablist">{TAB_KEYS.map(key => <button key={key} type="button" className="dsh-ip-tab" role="tab" aria-selected={tab === key} onClick={() => navigate(key)}>{tabLabel(key)}</button>)}</div><div className="dsh-ip-inline" style={{
        gap: 8
      }}><button type="button" className="dsh-ip-btn" onClick={() => navigate('metrics', 'create')}>{`+ ${t('newMetric')}`}</button><button type="button" className="dsh-ip-btn" disabled={layout === null} onClick={() => navigate('cards', 'create')}>{`+ ${t('newCard')}`}</button></div></div>{formError ? <div className="dsh-ip-banner">{`${formError.code ?? ''} ${formError.message ?? ''}`}</div> : null}<div hidden={tab !== 'metrics'}>{visited.has('metrics') ? <MetricsPage ctx={ctx} store={store} definitions={definitions} state={state} active={active} t={t} intent={intent} onIntentHandled={consumeIntent} error={formError} onError={setFormError} /> : null}</div><div hidden={tab !== 'cards'}>{visited.has('cards') ? <CardsPage store={store} definitions={definitions} state={state} t={t} intent={intent} onIntentHandled={consumeIntent} onNavigate={navigate} /> : null}</div><div hidden={tab !== 'general'}>{visited.has('general') ? <SettingsPage store={store} definitions={definitions} state={state} t={t} setFormError={setFormError} /> : null}</div></div>;
}
