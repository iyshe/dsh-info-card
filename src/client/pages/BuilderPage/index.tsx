/** Builder shell: page head, segmented tabs, summary line and cross-page intents. */
import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useStore } from '../../app/hooks.ts';
import { makeT } from '../../app/i18n.ts';
import { summarize } from '../../app/format.ts';
import { Alert, Button, Skeleton, Space, Typography } from '../../ui/arco.tsx';
import { SegmentedTabs } from '../../components/PageParts/index.tsx';
import { PlatformsPage } from '../PlatformsPage/index.tsx';
import { CardsPage } from '../CardsPage/index.tsx';
import { MetricsPage } from '../MetricsPage/index.tsx';
import { SettingsPage } from '../SettingsPage/index.tsx';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
const TAB_KEYS = ['platforms', 'metrics', 'cards', 'general'];

export function DismissibleError({ error, onClose }) {
  if (error === null || error === undefined) return null;
  return <Alert type="error" closable content={`${error.code ?? ''} ${error.message ?? ''}`.trim()} onClose={onClose} />;
}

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
    return <div className={css.builder}><div className={css.head}><div className={css.heading}><Typography.Title heading={5} className={css.title}>{t('panelTitle')}</Typography.Title><Typography.Text type="secondary" className={css.intro}>{t('panelSubtitle')}</Typography.Text></div><div className={css.headactions}><Button size="small" type="secondary" onClick={reload}>{t('reload')}</Button></div></div>{loadFailure === null ? <><Skeleton animation /><Skeleton animation /></> : <Alert type="error" content={`${loadFailure.code ?? ''} ${loadFailure.message ?? ''}`.trim()} />}</div>;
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
  const action = tab === 'platforms' ? <Button size="small" type="primary" onClick={() => navigate('platforms', 'create')}>{`+ ${t('newPlatform')}`}</Button> : tab === 'metrics' ? <Button size="small" type="primary" onClick={() => navigate('metrics', 'create')}>{`+ ${t('newMetric')}`}</Button> : tab === 'cards' ? <Button size="small" type="primary" onClick={() => navigate('cards', 'create')}>{`+ ${t('newCard')}`}</Button> : null;
  const refreshAction = <Button size="small" type="secondary" onClick={() => store.refresh?.(true)}>{t('refresh')}</Button>;
  const pane = tab === 'platforms' ? <PlatformsPage ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} intent={intent} onIntentHandled={consumeIntent} onError={setFormError} /> : tab === 'metrics' ? <MetricsPage ctx={ctx} store={store} definitions={definitions} state={state} active={active} t={t} intent={intent} onIntentHandled={consumeIntent} error={formError} onError={setFormError} attentionOnly={attentionOnly} onShowAll={() => setAttentionOnly(false)} /> : tab === 'cards' ? <CardsPage ctx={ctx} store={store} definitions={definitions} state={state} t={t} active={active} intent={intent} onIntentHandled={consumeIntent} onNavigate={navigate} onError={setFormError} /> : <SettingsPage store={store} definitions={definitions} state={state} t={t} setFormError={setFormError} />;
  return <div className={css.builder}><div className={css.head}><div className={css.heading}><Typography.Title heading={5} className={css.title}>{t('panelTitle')}</Typography.Title><Typography.Text type="secondary" className={css.intro}>{t('panelSubtitle')}</Typography.Text></div><Space size={8} className={css.headactions}>{refreshAction}{action}</Space></div><div className={css.summary}><span>{`${summary.metrics} ${t('summaryMetrics')}`}</span><span aria-hidden="true">·</span><span>{`${summary.cards} ${t('summaryCards')}`}</span>{summary.attention === 0 ? null : <><span aria-hidden="true">·</span><Button size="mini" type="text" status="warning" className={css.attention} aria-pressed={attentionOnly} onClick={() => {
      setAttentionOnly(value => !value);
      navigate('metrics');
    }}>{`${summary.attention} ${t('summaryAttention')}`}</Button></>}</div><SegmentedTabs label={t('tabsLabel')} tabs={tabs} value={tab} onChange={key => navigate(key)} /><div role="tabpanel" aria-label={tabLabel(tab)}>{pane}</div><DismissibleError error={formError} onClose={() => setFormError(null)} /></div>;
}
