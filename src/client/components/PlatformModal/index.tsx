/** Platform editor dialog: a namespace name and its parameter definitions. */
import * as React from 'react';
import { useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { CredentialField } from '../CredentialField/index.tsx';
import { ScriptEditor } from '../ScriptEditor/index.tsx';
import {
  buildPlatform,
  defaultParam,
  localized,
  metadataSourceOf,
  newPlatformDraft,
  paramDraftOf,
  platformDraftOf,
  platformSaveRequest,
  secretRefForParam,
  templateDraftOf,
} from '../../app/platform.ts';
import { buildScriptModel } from '../../app/script-ui.ts';
import { DEFAULT_PARAM_SCRIPT } from '../../app/script-defaults.ts';
import css from './index.module.css';

const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;

function RemoveButton({ label, onClick }) {
  return <Button type="text" size="mini" className={css.removebtn} aria-label={label} title={label} onClick={onClick}>{CLOSE}</Button>;
}

const TYPE_LABELS = {
  text: 'typeText',
  boolean: 'typeBoolean',
  select: 'typeSelect',
  secret: 'typeSecret',
  env: 'typeEnv',
  script: 'typeScript',
};

const NO_TEMPLATE = '__none__';

function readOnlyValue(t, param) {
  if (param.type === 'script') return param.script ?? '—';
  if (param.type === 'env') return param.env ?? '—';
  if (param.type === 'secret') return param.key ? t('configured') : t('notConfigured');
  if (param.type === 'boolean') return param.value === true ? 'true' : 'false';
  return String(param.value ?? '—');
}

/** Preview of the metadata a template will create alongside the platform. */
export function TemplateSummary({ template, t }) {
  if (template === undefined || template === null) return null;
  return <div className={css.template} data-template-summary="">
    <span className={css.templateNote}>{t('templateLocked')}</span>
    <span className={css.templateList}>{`${t('templateWillCreate')}${(template.defs ?? []).map(def => def.label ?? def.id).join(' · ')}`}</span>
  </div>;
}

/** Save a platform and refresh the state that can be affected by a template. */
export async function savePlatform(store, platform, payload, template, active) {
  const request = platformSaveRequest(platform, payload, template, active);
  await store.call(request.endpoint, request.payload);
  await store.loadDefinitions();
  if (request.reloadSnapshot) await store.loadSnapshot('snapshot');
  return request;
}

export function PlatformModal({
  ctx,
  store,
  t,
  active,
  definitions,
  platform,
  readOnly = false,
  onClose,
  onSaved,
  onError,
}) {
  const editing = platform !== null && platform !== undefined;
  const [draft, setDraft] = useState(() => platformDraftOf(platform, active));
  const [error, setError] = useState(null);
  const [templateId, setTemplateId] = useState(NO_TEMPLATE);
  const templates = editing ? [] : (definitions?.templates ?? []);
  const selectedTemplate = templates.find(entry => entry.id === templateId);
  const templateSelected = selectedTemplate !== undefined;
  const set = patch => setDraft({ ...draft, ...patch });
  const selectTemplate = id => {
    if (id === NO_TEMPLATE) {
      setTemplateId(NO_TEMPLATE);
      setDraft(newPlatformDraft());
      return;
    }
    const template = templates.find(entry => entry.id === id);
    if (template === undefined) return;
    const occupied = (definitions?.platforms ?? []).map(entry => entry?.id).filter(id => typeof id === 'string');
    setTemplateId(id);
    setDraft(templateDraftOf(template, occupied));
  };
  const setParam = (index, patch) => set({
    params: draft.params.map((param, position) => position === index ? { ...param, ...patch } : param),
  });
  const removeParam = index => {
    const key = String(draft.params[index]?.key ?? '').trim();
    if (key === '') {
      set({ params: draft.params.filter((_item, position) => position !== index) });
      return;
    }
    const refs = definitions?.dependencies?.params?.[`${draft.id}:${key}`];
    const affected = new Set(refs?.defs ?? []);
    const paramRefs = new Set((refs?.params ?? []).filter(owner => owner !== `${draft.id}:${key}`));
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const keyPattern = new RegExp(`ctx\\.params\\s*\\.\\s*${escapedKey}\\b|ctx\\.params\\s*\\[\\s*["']${escapedKey}["']\\s*\\]`);
    for (const param of draft.params) {
      if (param.key === key || param.type !== 'script' || typeof param.script !== 'string') continue;
      if (keyPattern.test(param.script)) paramRefs.add(`${draft.id}:${param.key}`);
    }
    if (affected.size === 0 && paramRefs.size === 0) {
      set({ params: draft.params.filter((_item, position) => position !== index) });
      return;
    }
    Modal.confirm({
      title: t('deleteParamTitle'),
      content: `${t('deleteParamConfirm')} ${affected.size} ${t('summaryMetrics')} · ${paramRefs.size} ${t('platformParams')}`,
      okText: t('remove'),
      cancelText: t('cancel'),
      onOk: () => set({ params: draft.params.filter((_item, position) => position !== index) }),
      ...popupProps(),
    });
  };
  const addParam = () => set({ params: [...draft.params, defaultParam('text')] });

  const save = async () => {
    setError(null);
    onError?.(null);
    const keys = draft.params.map(param => String(param.key ?? '').trim()).filter(Boolean);
    if (new Set(keys).size !== keys.length) {
      const failure = { code: 'duplicate-param', message: t('duplicateParamKey') };
      setError(failure);
      onError?.(failure);
      return;
    }
    try {
      const payload = buildPlatform(draft);
      await savePlatform(store, platform, payload, templateSelected ? selectedTemplate : null, active);
      onSaved?.(payload);
    } catch (failure) {
      setError(failure);
      onError?.(failure);
    }
  };

  const platformLabel = localized(platform?.label, active) || platform?.id || '';
  const title = readOnly ? `${t('platformDetail')} · ${platformLabel}` : editing ? `${t('editPlatform')} · ${platformLabel}` : t('newPlatform');
  const footer = readOnly
    ? <Space size={8}><Button size="small" onClick={onClose}>{t('close')}</Button></Space>
    : <Space size={8}><Button size="small" onClick={onClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={save}>{t('save')}</Button></Space>;

  const platformDefs = (definitions?.defs ?? []).filter(def => def.platform === platform?.id);

  if (readOnly) {
    return <Modal visible title={title} className={DIALOG_CLASS} onCancel={onClose} maskClosable={false} alignCenter style={{
      width: 'min(720px, calc(100vw - 48px))',
    }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}>
      <DialogSection title={t('sectionBasic')}><FieldGrid>
        <Field label={t('label')}><span className={css.value}>{platformLabel}</span></Field>
        <Field label={t('platformId')}><span className={css.mono}>{platform?.id}</span></Field>
      </FieldGrid></DialogSection>
      <DialogSection title={t('platformParams')} hint={t('builtinReadonly')}>
        <div className={css.list}>
          {(platform?.params ?? []).map(param => <div key={param.key} className={css.interface}>
            <div className={css.interfacehead}><span className={css.value}>{localized(param.label, active) || param.key}</span><span className={css.meta}>{t(TYPE_LABELS[param.type] ?? 'typeText')}</span></div>
            <span className={css.mono}>{readOnlyValue(t, param)}</span>
          </div>)}
        </div>
      </DialogSection>
      <DialogSection title={t('mainTab')}>
        {platformDefs.length === 0 ? <div className={css.meta}>{t('noMetrics')}</div> : platformDefs.map(def => <div key={def.id} className={css.interface}>
          <div className={css.interfacehead}><span className={css.value}>{def.label}</span><span className={css.meta}>{metadataSourceOf(def, definitions?.platforms ?? [], active)}</span></div>
        </div>)}
      </DialogSection>
    </div></Modal>;
  }

  const typeOptions = Object.entries(TYPE_LABELS).map(([value, labelKey]) => ({ value, label: t(labelKey) }));
  const scriptModel = buildScriptModel({ definitions, platformId: draft.id, draftPlatform: draft });
  const formatScript = async source => {
    const result = await store.call('script/format', { source });
    return result.source;
  };

  return <Modal visible title={title} className={DIALOG_CLASS} onCancel={onClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))',
  }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}>
    {templates.length === 0 ? null : <DialogSection title={t('platformTemplate')} hint={selectedTemplate?.description}>
      <FieldGrid columns={1}>
        <Field label={t('selectTemplate')} help={t('helpPlatformTemplate')}>
          <Select size="small" value={templateId} onChange={selectTemplate} options={[
            { value: NO_TEMPLATE, label: t('blankPlatform') },
            ...templates.map(template => ({ value: template.id, label: template.label ?? template.id })),
          ]} />
        </Field>
      </FieldGrid>
      <TemplateSummary template={selectedTemplate} t={t} />
    </DialogSection>}
    <DialogSection title={t('sectionBasic')}><FieldGrid>
      <Field label={t('label')} help={t('helpPlatformName')}><Input size="small" value={draft.label} onChange={value => set({ label: value })} /></Field>
      <Field label={t('platformId')} help={t('helpPlatformId')}><Input size="small" value={draft.id} disabled={editing} onChange={value => set({ id: value })} /></Field>
    </FieldGrid></DialogSection>
    <DialogSection title={t('platformParams')}>
      <div className={css.list}>{draft.params.map((param, index) => {
        const options = String(param.optionsText ?? '').split(',').map(entry => entry.trim()).filter(entry => entry !== '');
        return <div key={index} className={css.interface}>
          <div className={css.paramrow}>
            <Input size="small" value={param.key} disabled={templateSelected} onChange={value => setParam(index, { key: value })} placeholder={t('paramKey')} />
            <Input size="small" value={param.label} onChange={value => setParam(index, { label: value })} placeholder={t('paramLabel')} />
            <Select size="small" value={param.type} disabled={templateSelected} onChange={value => setParam(index, value === 'script' && String(param.script ?? '').trim() === '' ? { type: value, script: DEFAULT_PARAM_SCRIPT } : { type: value })} options={typeOptions} />
            {templateSelected ? null : <RemoveButton label={t('remove')} onClick={() => removeParam(index)} />}
          </div>
          <div className={css.paramvalue}>
            {param.type === 'text' && <Input size="small" value={param.value} onChange={value => setParam(index, { value })} placeholder={t('paramValue')} />}
            {param.type === 'boolean' && <Checkbox checked={param.value === true} onChange={checked => setParam(index, { value: checked })}>{t('paramValue')}</Checkbox>}
            {param.type === 'select' && <><Input size="small" value={param.optionsText} onChange={value => setParam(index, { optionsText: value })} placeholder={t('paramOptions')} /><Select size="small" value={param.value} onChange={value => setParam(index, { value })} options={options.map(option => ({ value: option, label: option }))} placeholder={t('paramValue')} /></>}
            {param.type === 'secret' && <CredentialField store={store} refName={param.ref || secretRefForParam(draft.id, param.key)} t={t} />}
            {param.type === 'env' && <Input size="small" value={param.env} onChange={value => setParam(index, { env: value })} placeholder={t('paramEnvName')} />}
            {param.type === 'script' && <ScriptEditor value={param.script ?? ''} onChange={value => setParam(index, { script: value })} model={scriptModel} label={t('scriptLabel')} placeholder="async function (ctx) { ... }" t={t} onFormat={formatScript} />}
          </div>
          {param.type === 'secret' ? <div className={css.meta}>{`${t('paramRef')}: ${param.ref || secretRefForParam(draft.id, param.key)}`}</div> : null}
          {param.type === 'script' ? <div className={css.meta}>{t('helpParamScript')}</div> : null}
        </div>;
      })}
      {templateSelected ? null : <Button type="dashed" long className={css.addrow} onClick={addParam}>{`+ ${t('addParam')}`}</Button>}</div>
      <div className={css.meta}>{t('helpParamType')}</div>
    </DialogSection>
    {error === null ? null : <Alert type="error" content={`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim()} />}
  </div></Modal>;
}
