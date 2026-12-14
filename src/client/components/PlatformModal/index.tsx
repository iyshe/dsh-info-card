/** Platform editor dialog: platform type, connection, authentication and shared parameters. */
import * as React from 'react';
import { useState } from 'react';
import { Alert, Button, Input, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { CredentialField } from '../CredentialField/index.tsx';
import { platformStatusLabel } from '../../app/i18n.ts';
import {
  buildPlatform,
  localized,
  newPlatformDraft,
  platformDraftOf,
  platformTypeOptions,
  secretRefFor,
  secretRefForPattern,
} from '../../app/platform.ts';
import css from './index.module.css';

const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;

function RemoveButton({
  label,
  onClick
}) {
  return <button type="button" className={css.removebtn} aria-label={label} title={label} onClick={onClick}>{CLOSE}</button>;
}

/** Read-only list of the values a platform type fixes for every instance. */
function fixedValues(connection, active) {
  return <div className={css.fixed}>{(connection?.fixed ?? []).map(entry => <div key={entry.value} className={css.fixedrow}><span className={css.meta}>{localized(entry.label, active)}</span><span className={css.mono}>{entry.value}</span></div>)}</div>;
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
  onError
}) {
  const editing = platform !== null && platform !== undefined;
  const platformTypes = definitions?.platformTypes ?? [];
  const [draft, setDraft] = useState(() => platformDraftOf(platform, active));
  const [error, setError] = useState(null);
  const set = patch => setDraft({
    ...draft,
    ...patch
  });
  const typeOf = platformTypes.find(type => (type.adapter ?? type.id) === draft.adapter);
  const adapter = draft.kind === 'adapter';
  const auth: any = draft.auth ?? {
    type: 'none'
  };
  const paramValue = key => draft.params.find(param => param.key === key)?.value ?? '';
  const setParam = (key, value) => set({
    params: draft.params.map(param => param.key === key ? {
      ...param,
      value
    } : param)
  });
  const setId = value => set({
    id: value,
    auth: draft.auth.type === 'none' ? draft.auth : {
      ...draft.auth,
      secretRef: adapter && typeOf !== undefined
        ? secretRefForPattern(typeOf.connection?.auth?.secretRefPattern, value)
        : secretRefFor(value)
    }
  });
  const pickType = value => {
    const type = platformTypes.find(entry => (entry.adapter ?? entry.id) === value);
    setDraft({
      ...newPlatformDraft(type, draft.id),
      label: draft.label
    });
  };
  const requestClose = () => onClose();
  const save = async () => {
    setError(null);
    onError(null);
    try {
      const platformDraft = buildPlatform(draft);
      await store.call(editing ? 'platform/update' : 'platform/define', editing ? {
        id: platform.id,
        platform: platformDraft
      } : {
        platform: platformDraft
      });
      await store.loadDefinitions();
      onSaved(platformDraft);
    } catch (failure) {
      setError(failure);
      onError(failure);
    }
  };
  const platformLabel = localized(platform?.label, active) || platform?.id || '';
  const platformDefs = (definitions?.defs ?? []).filter(def => def.preset === platform?.id);
  const title = readOnly ? `${t('platformDetail')} · ${platformLabel}` : editing ? `${t('editPlatform')} · ${platformLabel}` : t('newPlatform');
  const footer = readOnly ? <Space size={8}><Button size="small" onClick={requestClose}>{t('close')}</Button></Space> : <Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={save}>{t('save')}</Button></Space>;
  const readOnlyType = platform?.kind === 'adapter'
    ? platformTypes.find(type => (type.adapter ?? type.id) === platform.adapter)
    : undefined;
  const readOnlyDetails = <DialogSection title={t('sectionBasic')}><FieldGrid><Field label={t('label')}><span className={css.value}>{platformLabel}</span></Field><Field label={t('platformId')}><span className={css.mono}>{platform?.id}</span></Field>{readOnlyType ? <Field label={t('platformType')}><span className={css.value}>{localized(readOnlyType.label, active)}</span></Field> : null}<Field label={t('baseUrl')} wide><span className={css.mono}>{platform?.baseUrl ?? '—'}</span></Field><Field label={t('sectionAuth')}><span className={css.value}>{platformStatusLabel(t, platform?.status)}</span></Field></FieldGrid>{readOnlyType ? fixedValues(readOnlyType.connection, active) : null}</DialogSection>;
  if (readOnly) {
    return <Modal visible title={title} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
      width: 'min(720px, calc(100vw - 48px))'
    }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}>{readOnlyDetails}<DialogSection title={t('mainTab')} hint={t('builtinReadonly')}>{platformDefs.length === 0 ? <div className={css.meta}>{t('noMetrics')}</div> : platformDefs.map(def => {
      const entry = (platform?.interfaces ?? []).find(item => item.id === def.interface);
      const detail = entry === undefined
        ? (def.request === undefined ? '—' : `${def.request.method ?? 'GET'} ${def.request.path ?? '/'}`)
        : localized(entry.label, active) || def.interface;
      return <div key={def.id} className={css.interface}><div className={css.interfacehead}><span className={css.value}>{def.label}</span><span className={css.meta}>{detail}</span>{def.locked === true ? <span className={css.meta}>{t('builtin')}</span> : null}</div></div>;
    })}</DialogSection></div></Modal>;
  }
  const typeOptions = [{
    value: '',
    label: t('platformTypeHttp')
  }, ...platformTypeOptions(platformTypes, active)];
  const connectionFields = (typeOf?.connection?.fields ?? []).filter(field => field.target !== 'secret');
  const secretFields = (typeOf?.connection?.fields ?? []).filter(field => field.target === 'secret');
  return <Modal visible title={title} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(720px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid><Field label={t('label')} help={t('helpPlatformName')}><Input size="small" value={draft.label} onChange={value => set({
        label: value
      })} /></Field><Field label={t('platformId')} help={t('helpPlatformId')}><Input size="small" value={draft.id} disabled={editing} onChange={setId} /></Field>{editing ? null : <Field label={t('platformType')} help={t('helpPlatformType')}><Select size="small" value={draft.adapter ?? ''} onChange={pickType} options={typeOptions} /></Field>}{editing && adapter ? <Field label={t('platformType')}><span className={css.value}>{localized(typeOf?.label, active) || draft.adapter}</span></Field> : null}{adapter ? <Field label={t('baseUrl')} wide help={t('helpFixedBaseUrl')}><span className={css.mono}>{draft.baseUrl}</span></Field> : <Field label={t('baseUrl')} wide help={t('helpBaseUrl')}><Input size="small" value={draft.baseUrl} onChange={value => set({
        baseUrl: value
      })} /></Field>}</FieldGrid></DialogSection>{adapter ? <DialogSection title={t('sectionConnection')} hint={t('sectionConnectionHint')}><FieldGrid>{connectionFields.map(field => <Field key={field.id} label={localized(field.label, active) || field.id} help={field.help ? localized(field.help, active) : undefined}>{field.type === 'select' ? <Select size="small" value={paramValue(field.id)} onChange={value => setParam(field.id, value)} options={(field.options ?? []).map(value => ({
        value,
        label: value
      }))} /> : <Input size="small" value={String(paramValue(field.id) ?? '')} onChange={value => setParam(field.id, value)} />}</Field>)}{secretFields.map(field => <Field key={field.id} label={localized(field.label, active) || field.id} wide help={field.help ? localized(field.help, active) : t('helpCredential')}><CredentialField store={store} refName={auth.secretRef ?? secretRefFor(draft.id)} t={t} /></Field>)}</FieldGrid>{fixedValues(typeOf?.connection, active)}</DialogSection> : <><DialogSection title={t('sectionAuth')}><FieldGrid><Field label={t('authType')} help={t('helpAuthType')}><Select size="small" value={auth.type} onChange={value => set({
        auth: {
          type: value,
          secretRef: value === 'none' ? undefined : auth.secretRef ?? secretRefFor(draft.id),
          name: value === 'header' || value === 'query' ? auth.name ?? 'Authorization' : undefined
        }
      })} options={[{
        value: 'none',
        label: 'none'
      }, {
        value: 'bearer',
        label: 'bearer'
      }, {
        value: 'header',
        label: 'header'
      }, {
        value: 'query',
        label: 'query'
      }, {
        value: 'basic',
        label: 'basic'
      }]} /></Field>{auth.type === 'header' || auth.type === 'query' ? <Field label={t('headerName')} help={t('helpAuthName')}><Input size="small" value={auth.name ?? ''} onChange={value => set({
        auth: {
          ...auth,
          name: value
        }
      })} /></Field> : null}{auth.type !== 'none' ? <Field label={t('credentials')} wide help={t('helpCredential')}><CredentialField store={store} refName={auth.secretRef ?? secretRefFor(draft.id)} t={t} /></Field> : null}</FieldGrid></DialogSection><DialogSection title={t('platformParams')}><div className={css.list}>{draft.params.map((param, index) => <div key={index} className={css.paramrow}><Input size="small" value={param.key} onChange={value => set({
        params: draft.params.map((item, position) => position === index ? {
          ...item,
          key: value
        } : item)
      })} placeholder={t('paramKey')} /><Input size="small" value={param.label} onChange={value => set({
        params: draft.params.map((item, position) => position === index ? {
          ...item,
          label: value
        } : item)
      })} placeholder={t('paramLabel')} /><Input size="small" value={param.value} onChange={value => set({
        params: draft.params.map((item, position) => position === index ? {
          ...item,
          value
        } : item)
      })} placeholder={t('paramValue')} /><RemoveButton label={t('remove')} onClick={() => set({
        params: draft.params.filter((_item, position) => position !== index)
      })} /></div>)}<button type="button" className={css.addrow} onClick={() => set({
        params: [...draft.params, {
          key: '',
          label: '',
          type: 'text',
          value: ''
        }]
      })}>{`+ ${t('addParam')}`}</button></div></DialogSection></>}{error === null ? null : <Alert type="error" content={`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim()} />}</div></Modal>;
}
