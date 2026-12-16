/** Settings page: request policy and configuration, each as a quiet section. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Typography } from '../../ui/arco.tsx';
import { settingsDirty } from '../../app/format.ts';
import { applyImport, exportConfig } from '../../app/config-io.ts';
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
      await applyImport(store, parsed, { definitions, state });
      setFormError(null);
    } catch (error) {
      setFormError(error);
    }
  };
  const note = justSaved ? t('saved') : dirty ? t('dirtyHint') : '';
  return <div className={chrome.pane}><section className={css.section}><Typography.Text bold className={css.sectiontitle}>{t('sectionRefresh')}</Typography.Text><Form layout="horizontal" labelCol={{
        flex: '132px'
      }} wrapperCol={{
        flex: 1
      }} labelAlign="left" colon={false} className={css.fields}><Form.Item label={t('timeout')}><InputNumber size="small" min={1000} max={120000} step={500} value={timeoutValue} onChange={value => setTimeoutValue(value)} /></Form.Item><Form.Item label={t('allowHttp')}><Checkbox checked={allowHttp} onChange={checked => setAllowHttp(checked)} /></Form.Item></Form><div className={css.savebar}><span className={chrome.note} data-tone={justSaved ? 'saved' : dirty ? 'dirty' : undefined} aria-live="polite">{note}</span><Button size="small" type="primary" disabled={!dirty} onClick={saveSettings}>{t('save')}</Button></div></section><section className={css.section}><Typography.Text bold className={css.sectiontitle}>{t('sectionConfig')}</Typography.Text><Form layout="horizontal" labelCol={{
        flex: '132px'
      }} wrapperCol={{
        flex: 1
      }} labelAlign="left" colon={false} className={css.fields}><Form.Item label={t('dataDir')}><span className={css.mono}>{`${definitions.dataDir.path} (${definitions.dataDir.source})`}</span></Form.Item><Form.Item label={t('configJson')}><span className={css.actions}><Button size="small" type="secondary" onClick={() => setIo(JSON.stringify(exportConfig(definitions, state), null, 2))}>{t('exportConfig')}</Button><Button size="small" type="secondary" onClick={importConfig}>{t('importConfig')}</Button></span></Form.Item></Form><Input.TextArea autoSize={{
        minRows: 8,
        maxRows: 18
      }} value={io} onChange={value => setIo(value)} /></section></div>;
}
