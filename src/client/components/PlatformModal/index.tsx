/** Platform editor dialog: connection, authentication and shared parameters. Interface management lives in its own dialog. */
import * as React from 'react';
import { useState } from 'react';
import { Alert, Button, Input, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { CredentialField } from '../CredentialField/index.tsx';
import { platformStatusLabel } from '../../app/i18n.ts';
import { buildInterface, buildPlatform, interfaceDraftOf, localized, platformDraftOf, secretRefFor } from '../../app/platform.ts';
import css from './index.module.css';

const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;

function RemoveButton({
  label,
  onClick
}) {
  return <button type="button" className={css.removebtn} aria-label={label} title={label} onClick={onClick}>{CLOSE}</button>;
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
  const [draft, setDraft] = useState(() => platformDraftOf(platform, active));
  const [error, setError] = useState(null);
  const set = patch => setDraft({
    ...draft,
    ...patch
  });
  const requestClose = () => onClose();
  const save = async () => {
    setError(null);
    onError(null);
    try {
      const platformDraft = {
        ...buildPlatform(draft),
        interfaces: (platform?.interfaces ?? []).map(entry => buildInterface(interfaceDraftOf(entry, active)))
      };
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
  const auth: any = draft.auth ?? {
    type: 'none'
  };
  const footer = readOnly ? <Space size={8}><Button size="small" onClick={requestClose}>{t('close')}</Button></Space> : <Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={save}>{t('save')}</Button></Space>;
  if (readOnly) {
    return <Modal visible title={title} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
      width: 'min(720px, calc(100vw - 48px))'
    }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid><Field label={t('label')}><span className={css.value}>{platformLabel}</span></Field><Field label={t('platformId')}><span className={css.mono}>{platform?.id}</span></Field><Field label={t('baseUrl')} wide><span className={css.mono}>{platform?.baseUrl ?? '—'}</span></Field><Field label={t('sectionAuth')}><span className={css.value}>{platformStatusLabel(t, platform?.status)}</span></Field></FieldGrid></DialogSection><DialogSection title={t('sectionInterfaces')} hint={t('builtinReadonly')}>{platform?.interfaces?.map(entry => <div key={entry.id} className={css.interface}><div className={css.interfacehead}><span className={css.value}>{localized(entry.label, active) || entry.id}</span><span className={css.mono}>{entry.id}</span><span className={css.meta}>{`${(entry.fields ?? []).length} ${t('interfaceFields')}`}</span></div></div>)}</DialogSection><DialogSection title={t('mainTab')} hint={`${platformDefs.length} ${t('summaryMetrics')}`}>{platformDefs.length === 0 ? <div className={css.meta}>{t('noMetrics')}</div> : platformDefs.map(def => {
      const entry = (platform?.interfaces ?? []).find(item => item.id === def.interface);
      return <div key={def.id} className={css.interface}><div className={css.interfacehead}><span className={css.value}>{def.label}</span><span className={css.meta}>{localized(entry?.label, active) || def.interface || '—'}</span>{def.locked === true ? <span className={css.meta}>{t('builtin')}</span> : null}</div></div>;
    })}</DialogSection></div></Modal>;
  }
  return <Modal visible title={title} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(720px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={footer} />} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid><Field label={t('label')} help={t('helpPlatformName')}><Input size="small" value={draft.label} onChange={value => set({
        label: value
      })} /></Field><Field label={t('platformId')} help={t('helpPlatformId')}><Input size="small" value={draft.id} disabled={editing} onChange={value => set({
        id: value,
        auth: draft.auth.type === 'none' ? draft.auth : {
          ...draft.auth,
          secretRef: secretRefFor(value)
        }
      })} /></Field><Field label={t('baseUrl')} wide help={t('helpBaseUrl')}><Input size="small" value={draft.baseUrl} onChange={value => set({
        baseUrl: value
      })} /></Field></FieldGrid></DialogSection><DialogSection title={t('sectionAuth')}><FieldGrid><Field label={t('authType')} help={t('helpAuthType')}><Select size="small" value={auth.type} onChange={value => set({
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
      })}>{`+ ${t('addParam')}`}</button></div></DialogSection>{error === null ? null : <Alert type="error" content={`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim()} />}</div></Modal>;
}