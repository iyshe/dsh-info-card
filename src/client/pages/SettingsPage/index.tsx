/** Settings page: refresh policy and configuration, each as a hairline section. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Checkbox, Input, InputNumber } from '../../ui/arco.tsx';
import { settingsDirty } from '../../app/format.ts';
export function SettingsPage({
  store,
  definitions,
  state,
  t,
  setFormError
}) {
  const settings = definitions.settings;
  const [interval, setIntervalValue] = useState(Math.round(settings.refreshMinIntervalMs / 1000));
  const [timeoutValue, setTimeoutValue] = useState(settings.timeoutMs);
  const [allowHttp, setAllowHttp] = useState(settings.allowHttp === true);
  const [io, setIo] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const draft = {
    refreshMinIntervalMs: Number(interval) * 1000,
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
  return <div className="dsh-ip-pg-pane"><section className="dsh-ip-pg-section"><h3 className="dsh-ip-pg-sectiontitle">{t('sectionRefresh')}</h3><div className="dsh-ip-pg-fields"><div className="dsh-ip-pg-field"><span className="dsh-ip-pg-fieldlabel">{t('refreshInterval')}</span><span className="dsh-ip-pg-fieldcontrol"><InputNumber size="small" min={30} max={86400} step={30} value={interval} onChange={value => setIntervalValue(value)} /></span></div><div className="dsh-ip-pg-field"><span className="dsh-ip-pg-fieldlabel">{t('timeout')}</span><span className="dsh-ip-pg-fieldcontrol"><InputNumber size="small" min={1000} max={120000} step={500} value={timeoutValue} onChange={value => setTimeoutValue(value)} /></span></div><div className="dsh-ip-pg-field"><span className="dsh-ip-pg-fieldlabel">{t('allowHttp')}</span><span className="dsh-ip-pg-fieldcontrol"><Checkbox checked={allowHttp} onChange={checked => setAllowHttp(checked)} /></span></div></div><div className="dsh-ip-pg-savebar"><span className="dsh-ip-pg-note" data-tone={justSaved ? 'saved' : dirty ? 'dirty' : undefined} aria-live="polite">{note}</span><button type="button" className="dsh-ip-pg-action" data-variant="primary" disabled={!dirty} onClick={saveSettings}>{t('save')}</button></div></section><section className="dsh-ip-pg-section"><h3 className="dsh-ip-pg-sectiontitle">{t('sectionConfig')}</h3><div className="dsh-ip-pg-fields"><div className="dsh-ip-pg-field"><span className="dsh-ip-pg-fieldlabel">{t('dataDir')}</span><span className="dsh-ip-pg-fieldcontrol"><span className="dsh-ip-pg-mono">{`${definitions.dataDir.path} (${definitions.dataDir.source})`}</span></span></div><div className="dsh-ip-pg-field"><span className="dsh-ip-pg-fieldlabel">{t('configJson')}</span><span className="dsh-ip-pg-fieldcontrol"><button type="button" className="dsh-ip-pg-action" data-variant="ghost" onClick={() => setIo(JSON.stringify({
            version: 1,
            defs,
            layout
          }, null, 2))}>{t('exportConfig')}</button><button type="button" className="dsh-ip-pg-action" data-variant="ghost" onClick={importConfig}>{t('importConfig')}</button></span></div></div><Input.TextArea autoSize={{
        minRows: 8,
        maxRows: 18
      }} value={io} onChange={value => setIo(value)} /></section></div>;
}