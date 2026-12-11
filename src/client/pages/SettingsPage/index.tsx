/** Settings page: refresh policy, data directory and config import/export. */
import * as React from 'react';
import { useState } from 'react';
import { Button, Checkbox, Input, InputNumber, Space } from '../../ui/arco.tsx';
import { field } from '../../ui/controls.tsx';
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
        }}>{`${definitions.dataDir.path} (${definitions.dataDir.source})`}</span>)}{field(t('refreshInterval'), <InputNumber size="small" min={30} max={86400} step={30} value={interval} onChange={value => setIntervalValue(value)} />)}{field(t('timeout'), <InputNumber size="small" min={1000} max={120000} step={500} value={timeoutValue} onChange={value => setTimeoutValue(value)} />)}{field(t('allowHttp'), <Checkbox checked={allowHttp} onChange={checked => setAllowHttp(checked)} />)}<div className="dsh-ip-inline" style={{
          gridColumn: '1 / -1',
          justifyContent: 'flex-end'
        }}><Button size="small" type="primary" onClick={saveSettings}>{t('save')}</Button></div></div></section><section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{t('configJson')}</h3><Space size={6}><Button size="small" onClick={() => setIo(JSON.stringify({
            version: 1,
            defs,
            layout
          }, null, 2))}>{t('exportConfig')}</Button><Button size="small" onClick={importConfig}>{t('importConfig')}</Button></Space></div><Input.TextArea autoSize={{
          minRows: 8,
          maxRows: 18
        }} value={io} onChange={value => setIo(value)} /></section></div>;
}