/** Builder shell: page head, segmented tabs, summary line and cross-page intents. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useStore } from '../../app/hooks.ts';
import { makeT } from '../../app/i18n.ts';
import { summarize } from '../../app/format.ts';
import { SegmentedTabs } from '../../components/PageParts/index.tsx';
import { PlatformsPage } from '../PlatformsPage/index.tsx';
import { CardsPage } from '../CardsPage/index.tsx';
import { MetricsPage } from '../MetricsPage/index.tsx';
import { SettingsPage } from '../SettingsPage/index.tsx';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
const TAB_KEYS = ['platforms', 'metrics', 'cards', 'general'];
export function BuilderSection({
  ctx,
  store
}) {
  const state = useStore(store);
  const active = useLocale(ctx);
  const t = useMemo(() => makeT(active), [active]);
  const [intent, setIntent] = useState(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [formError, setFormError] = useState(null);
  useEffect(() => {
    void store.loadDefinitions().catch(error => setFormError(error));
  }, [store, active]);
  const definitions = state.definitions;
  const tab = state.tab ?? 'platforms';
  // Until `definitions` arrives the page has no content of its own, so a failed
  // load must show its reason here: the skeleton branch is the only surface a
  // broken channel would otherwise leave blank.
  const loadFailure = formError ?? (typeof state.banner === 'string' && state.banner !== '' ? { message: state.banner } : null);
  const reload = () => {
    setFormError(null);
    void store.loadDefinitions().catch(error => setFormError(error));
    store.refresh?.(true);
  };
  if (definitions === null) {
    return <div className={css.builder}><div className={css.head}><div className={css.heading}><h2 className={css.title}>{t('panelTitle')}</h2><p className={css.intro}>{t('panelSubtitle')}</p></div><div className={css.headactions}><button type="button" className={chrome.action} data-variant="ghost" onClick={reload}>{t('reload')}</button></div></div>{loadFailure === null ? <><div className={chrome.skeleton} /><div className={chrome.skeleton} /></> : <div className={css.banner} role="alert">{`${loadFailure.code ?? ''} ${loadFailure.message ?? ''}`.trim()}</div>}</div>;
  }
  const summary = summarize(definitions, state.snapshot, state.layout);
  const navigate = (nextTab, action?) => {
    store.setTab?.(nextTab);
    if (action !== undefined) setIntent({
      tab: nextTab,
      action,
      nonce: Date.now()
    });
  };
  const consumeIntent = () => setIntent(null);
  const tabLabel = key => key === 'platforms' ? t('platformsTab') : key === 'metrics' ? t('mainTab') : key === 'cards' ? t('cardsTab') : t('settingsTab');
  const countOf = key => key === 'platforms' ? (definitions.platforms?.length ?? 0) : key === 'metrics' ? summary.metrics : key === 'cards' ? summary.cards : undefined;
  const tabs = TAB_KEYS.map(key => ({
    key,
    label: tabLabel(key),
    count: countOf(key)
  }));
  const action = tab === 'platforms' ? <button type="button" className={chrome.action} data-variant="primary" onClick={() => navigate('platforms', 'create')}>{`+ ${t('newPlatform')}`}</button> : tab === 'metrics' ? <button type="button" className={chrome.action} data-variant="primary" onClick={() => navigate('metrics', 'create')}>{`+ ${t('newMetric')}`}</button> : tab === 'cards' ? <button type="button" className={chrome.action} data-variant="primary" onClick={() => navigate('cards', 'create')}>{`+ ${t('newCard')}`}</button> : null;
  const refreshAction = <button type="button" className={chrome.action} data-variant="ghost" onClick={() => store.refresh?.(true)}>{t('refresh')}</button>;
  const pane = tab === 'platforms' ? <PlatformsPage ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} intent={intent} onIntentHandled={consumeIntent} onError={setFormError} /> : tab === 'metrics' ? <MetricsPage ctx={ctx} store={store} definitions={definitions} state={state} active={active} t={t} intent={intent} onIntentHandled={consumeIntent} error={formError} onError={setFormError} attentionOnly={attentionOnly} onShowAll={() => setAttentionOnly(false)} /> : tab === 'cards' ? <CardsPage ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} intent={intent} onIntentHandled={consumeIntent} onNavigate={navigate} onError={setFormError} /> : <SettingsPage store={store} definitions={definitions} state={state} t={t} setFormError={setFormError} />;
  return <div className={css.builder}><div className={css.head}><div className={css.heading}><h2 className={css.title}>{t('panelTitle')}</h2><p className={css.intro}>{t('panelSubtitle')}</p></div>{action === null ? <div className={css.headactions}>{refreshAction}</div> : <div className={css.headactions}>{refreshAction}{action}</div>}</div><div className={css.summary}><span>{`${summary.metrics} ${t('summaryMetrics')}`}</span><span aria-hidden="true">·</span><span>{`${summary.cards} ${t('summaryCards')}`}</span>{summary.attention === 0 ? null : <><span aria-hidden="true">·</span><button type="button" className={css.attention} aria-pressed={attentionOnly} onClick={() => {
      setAttentionOnly(value => !value);
      navigate('metrics');
    }}>{`${summary.attention} ${t('summaryAttention')}`}</button></>}</div><SegmentedTabs label={t('tabsLabel')} tabs={tabs} value={tab} onChange={key => navigate(key)} /><div id={`dsh-ip-pane-${tab}`} role="tabpanel" aria-labelledby={`dsh-ip-tab-${tab}`}>{pane}</div>{formError === null ? null : <div className={css.banner}>{`${formError.code ?? ''} ${formError.message ?? ''}`}</div>}</div>;
}
