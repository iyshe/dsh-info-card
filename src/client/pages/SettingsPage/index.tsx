/** Settings page: request policy and configuration, each as a hairline section. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Checkbox, Input, InputNumber } from '../../ui/arco.tsx';
import { settingsDirty } from '../../app/format.ts';
import css from './index.module.css';
import chrome from '../../components/PageParts/index.module.css';
export function SettingsPage({
  store,
  definitions,
  state,
  t,
  setFormError
}) {
  const settings = definitions.settings;
  const [timeoutValue, setTimeoutValue] = useState(settings.timeoutMs);
  const [allowHttp, setAllowHttp] = useState(settings.allowHttp === true);
  const [io, setIo] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const draft = {
    timeoutMs: Number(timeoutValue),
    allowHttp: allowHttp === true
  };
  const dirty = settingsDirty(settings, draft);
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [justSaved]);
  const saveSettings = async () => {
    try {
      await store.call('settings', {
        settings: draft
      });
      setFormError(null);
      setJustSaved(true);
      await store.loadDefinitions();
    } catch (error) {
      setFormError(error);
    }
  };
  const importConfig = async () => {
    try {
      const parsed = JSON.parse(io);
      for (const platform of parsed.platforms ?? []) {
        try {
          await store.call('platform/define', {
            platform
          });
        } catch (error) {
          if (error.code === 'duplicate-id') await store.call('platform/update', {
            id: platform.id,
            platform
          });else throw error;
        }
      }
      for (const def of parsed.defs ?? []) {
        try {
          await store.call('define', {
            def
          });
        } catch (error) {
          if (error.code === 'duplicate-id') await store.call('update', {
            id: def.id,
            def
          });else throw error;
        }
      }
      if (parsed.layout !== undefined) {
        await store.call('layout/save', {
          revision: state.revision,
          layout: parsed.layout
        });
        await store.loadLayout();
      }
      await store.loadDefinitions();
      await store.loadSnapshot('snapshot');
      setFormError(null);
    } catch (error) {
      setFormError(error);
    }
  };
  const note = justSaved ? t('saved') : dirty ? t('dirtyHint') : '';
  return <div className={chrome.pane}><section className={css.section}><h3 className={css.sectiontitle}>{t('sectionRefresh')}</h3><div className={css.fields}><div className={css.field}><span className={css.fieldlabel}>{t('timeout')}</span><span className={css.fieldcontrol}><InputNumber size="small" min={1000} max={120000} step={500} value={timeoutValue} onChange={value => setTimeoutValue(value)} /></span></div><div className={css.field}><span className={css.fieldlabel}>{t('allowHttp')}</span><span className={css.fieldcontrol}><Checkbox checked={allowHttp} onChange={checked => setAllowHttp(checked)} /></span></div></div><div className={css.savebar}><span className={chrome.note} data-tone={justSaved ? 'saved' : dirty ? 'dirty' : undefined} aria-live="polite">{note}</span><button type="button" className={chrome.action} data-variant="primary" disabled={!dirty} onClick={saveSettings}>{t('save')}</button></div></section><section className={css.section}><h3 className={css.sectiontitle}>{t('sectionConfig')}</h3><div className={css.fields}><div className={css.field}><span className={css.fieldlabel}>{t('dataDir')}</span><span className={css.fieldcontrol}><span className={css.mono}>{`${definitions.dataDir.path} (${definitions.dataDir.source})`}</span></span></div><div className={css.field}><span className={css.fieldlabel}>{t('configJson')}</span><span className={css.fieldcontrol}><button type="button" className={chrome.action} data-variant="ghost" onClick={() => setIo(JSON.stringify({
            version: 2,
            platforms: definitions.platforms ?? [],
            defs,
            layout
          }, null, 2))}>{t('exportConfig')}</button><button type="button" className={chrome.action} data-variant="ghost" onClick={importConfig}>{t('importConfig')}</button></span></div></div><Input.TextArea autoSize={{
        minRows: 8,
        maxRows: 18
      }} value={io} onChange={value => setIo(value)} /></section></div>;
}