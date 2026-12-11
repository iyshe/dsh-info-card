/** Settings page: refresh policy, data directory and config import/export. */
import * as React from 'react';
import { useState } from 'react';
import { field, TextInput } from '../../ui/controls.tsx';
export function SettingsPage({
  store,
  definitions,
  state,
  t,
  setFormError
}) {
  const settings = definitions.settings;
  const [interval, setIntervalValue] = useState(String(Math.round(settings.refreshMinIntervalMs / 1000)));
  const [timeoutValue, setTimeoutValue] = useState(String(settings.timeoutMs));
  const [allowHttp, setAllowHttp] = useState(settings.allowHttp === true);
  const [io, setIo] = useState('');
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const saveSettings = async () => {
    try {
      await store.call('settings', {
        settings: {
          refreshMinIntervalMs: Number(interval) * 1000,
          timeoutMs: Number(timeoutValue),
          allowHttp
        }
      });
      setFormError(null);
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
    } catch (error) {
      setFormError(error);
    }
  };
  return <div className="dsh-ip-settings"><section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{t('settingsTab')}</h3></div><div className="dsh-ip-form">{field(t('dataDir'), <span className="dsh-ip-hint" style={{
          wordBreak: 'break-all'
        }}>{`${definitions.dataDir.path} (${definitions.dataDir.source})`}</span>)}{field(t('refreshInterval'), <TextInput value={interval} onChange={event => setIntervalValue(event.target.value)} />)}{field(t('timeout'), <TextInput value={timeoutValue} onChange={event => setTimeoutValue(event.target.value)} />)}{field(t('allowHttp'), <input type="checkbox" checked={allowHttp} onChange={event => setAllowHttp(event.target.checked)} />)}<div className="dsh-ip-inline" style={{
          gridColumn: '1 / -1',
          justifyContent: 'flex-end'
        }}><button type="button" className="dsh-ip-btn" onClick={saveSettings}>{t('save')}</button></div></div></section><section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{t('configJson')}</h3><span className="dsh-ip-inline" style={{
          gap: 6
        }}><button type="button" className="dsh-ip-btn" onClick={() => setIo(JSON.stringify({
            version: 1,
            defs,
            layout
          }, null, 2))}>{t('exportConfig')}</button><button type="button" className="dsh-ip-btn" onClick={importConfig}>{t('importConfig')}</button></span></div><textarea className="dsh-ip-textarea" style={{
        minHeight: 240
      }} value={io} onChange={event => setIo(event.target.value)}></textarea></section></div>;
}
