/** Platform editor dialog: a namespace name and its parameter definitions. */
import * as React from 'react';
import { useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { CredentialField } from '../CredentialField/index.tsx';
import { ExpressionInput } from '../ExpressionInput/index.tsx';
import {
  buildPlatform,
  defaultParam,
  localized,
  metadataSourceOf,
  newPlatformDraft,
  paramDraftOf,
  platformDraftOf,
  secretRefForParam,
} from '../../app/platform.ts';
import css from './index.module.css';

const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;

function RemoveButton({ label, onClick }) {
  return <button type="button" className={css.removebtn} aria-label={label} title={label} onClick={onClick}>{CLOSE}</button>;
}

const TYPE_LABELS = {
  text: 'typeText',
  boolean: 'typeBoolean',
  select: 'typeSelect',
  secret: 'typeSecret',
  env: 'typeEnv',
  expression: 'typeExpression',
};

function readOnlyValue(t, param) {
  if (param.type === 'expression') return param.expression ?? '—';
  if (param.type === 'env') return param.env ?? '—';
  if (param.type === 'secret') return param.key ? t('configured') : t('notConfigured');
  if (param.type === 'boolean') return param.value === true ? 'true' : 'false';
  return String(param.value ?? '—');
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
  const set = patch => setDraft({ ...draft, ...patch });
  const setParam = (index, patch) => set({
    params: draft.params.map((param, position) => position === index ? { ...param, ...patch } : param),
  });
  const removeParam = index => {
    const key = String(draft.params[index]?.key ?? '').trim();
    const affected = key === '' ? [] : (definitions?.defs ?? []).filter(def => (
      JSON.stringify(def).includes(`{param:${key}}`) || JSON.stringify(def).includes(`$${draft.id}.${key}`)
    ));
    const token = `$${draft.id}.${key}`;
    const paramRefs = key === '' ? 0 : [
      ...(definitions?.platforms ?? []).filter(entry => entry.id !== draft.id).flatMap(entry => entry.params ?? []),
      ...draft.params.filter(param => param.key !== key).map(param => ({ expression: param.expression })),
    ].filter(param => typeof param.expression === 'string' && param.expression.includes(token)).length;
    if (affected.length === 0) {
      set({ params: draft.params.filter((_item, position) => position !== index) });
      return;
    }
    Modal.confirm({
      title: t('deleteParamTitle'),
      content: `${t('deleteParamConfirm')} ${affected.length} ${t('summaryMetrics')} · ${paramRefs} ${t('platformParams')}`,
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
      await store.call(editing ? 'platform/update' : 'platform/define', editing ? { id: platform.id, platform: payload } : { platform: payload });
      await store.loadDefinitions();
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
  const completionPlatforms = [
    ...(definitions?.platforms ?? []).filter(entry => entry.id !== draft.id),
    {
      id: draft.id,
      label: draft.label || draft.id,
      params: draft.params.filter(param => String(param.key ?? '').trim() !== '').map(param => ({
        key: param.key,
        label: param.label || param.key,
        type: param.type,
      })),
    },
  ];
  const functions = definitions?.functions ?? [];

  return <Modal visible title={title} className={DIALOG_CLASS} onCancel={onClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))',
  }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}>
    <DialogSection title={t('sectionBasic')}><FieldGrid>
      <Field label={t('label')} help={t('helpPlatformName')}><Input size="small" value={draft.label} onChange={value => set({ label: value })} /></Field>
      <Field label={t('platformId')} help={t('helpPlatformId')}><Input size="small" value={draft.id} disabled={editing} onChange={value => set({ id: value })} /></Field>
    </FieldGrid></DialogSection>
    <DialogSection title={t('platformParams')}>
      <div className={css.list}>{draft.params.map((param, index) => {
        const options = String(param.optionsText ?? '').split(',').map(entry => entry.trim()).filter(entry => entry !== '');
        return <div key={index} className={css.interface}>
          <div className={css.paramrow}>
            <Input size="small" value={param.key} onChange={value => setParam(index, { key: value })} placeholder={t('paramKey')} />
            <Input size="small" value={param.label} onChange={value => setParam(index, { label: value })} placeholder={t('paramLabel')} />
            <Select size="small" value={param.type} onChange={value => setParam(index, { type: value })} options={typeOptions} />
            <RemoveButton label={t('remove')} onClick={() => removeParam(index)} />
          </div>
          <div className={css.paramvalue}>
            {param.type === 'text' && <Input size="small" value={param.value} onChange={value => setParam(index, { value })} placeholder={t('paramValue')} />}
            {param.type === 'boolean' && <Checkbox checked={param.value === true} onChange={checked => setParam(index, { value: checked })}>{t('paramValue')}</Checkbox>}
            {param.type === 'select' && <><Input size="small" value={param.optionsText} onChange={value => setParam(index, { optionsText: value })} placeholder={t('paramOptions')} /><Select size="small" value={param.value} onChange={value => setParam(index, { value })} options={options.map(option => ({ value: option, label: option }))} placeholder={t('paramValue')} /></>}
            {param.type === 'secret' && <CredentialField store={store} refName={param.ref || secretRefForParam(draft.id, param.key)} t={t} />}
            {param.type === 'env' && <Input size="small" value={param.env} onChange={value => setParam(index, { env: value })} placeholder={t('paramEnvName')} />}
            {param.type === 'expression' && <ExpressionInput value={param.expression ?? ''} onChange={value => setParam(index, { expression: value })} functions={functions} platforms={completionPlatforms} t={t} />}
          </div>
          {param.type === 'secret' ? <div className={css.meta}>{`${t('paramRef')}: ${param.ref || secretRefForParam(draft.id, param.key)}`}</div> : null}
          {param.type === 'expression' ? <div className={css.meta}>{t('helpParamFnArgs')}</div> : null}
        </div>;
      })}
      <button type="button" className={css.addrow} onClick={addParam}>{`+ ${t('addParam')}`}</button></div>
      <div className={css.meta}>{t('helpParamType')}</div>
    </DialogSection>
    {error === null ? null : <Alert type="error" content={`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim()} />}
  </div></Modal>;
}
