/** Interface manager for one platform: list, create, edit, test and remove interfaces. */
import * as React from 'react';
import { useState } from 'react';
import { Alert, Button, Input, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { buildDescriptor, interfaceDraftOf, localized, newInterfaceDraft } from '../../app/platform.ts';
import css from './index.module.css';

const CLOSE = <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;

function RemoveButton({
  label,
  onClick
}) {
  return <button type="button" className={css.removebtn} aria-label={label} title={label} onClick={onClick}>{CLOSE}</button>;
}

export function InterfaceModal({
  store,
  t,
  active,
  platform,
  onClose,
  onError
}) {
  const [interfaces, setInterfaces] = useState(() => (platform.interfaces ?? []).map(entry => interfaceDraftOf(entry, active)));
  const [mode, setMode] = useState(() => interfaces.length === 0 ? 'new' : 'list');
  const [editing, setEditing] = useState(interfaces.length === 0 ? { index: -1, draft: newInterfaceDraft() } : null);
  const [error, setError] = useState(null);
  const [tested, setTested] = useState(null);
  const requestClose = () => onClose();
  const platformLabel = localized(platform.label, active) || platform.id;
  const descriptorWith = drafts => buildDescriptor(platform, drafts, active);
  const persist = async next => {
    const result = await store.call('platform/update', {
      id: platform.id,
      platform: descriptorWith(next)
    });
    await store.loadDefinitions();
    return (result.platform.interfaces ?? []).map(entry => interfaceDraftOf(entry, active));
  };
  const startNew = () => {
    setEditing({
      index: -1,
      draft: newInterfaceDraft()
    });
    setMode('new');
    setTested(null);
    setError(null);
  };
  const startEdit = index => {
    setEditing({
      index,
      draft: JSON.parse(JSON.stringify(interfaces[index]))
    });
    setMode('edit');
    setTested(null);
    setError(null);
  };
  const backToList = () => {
    setMode('list');
    setEditing(null);
    setTested(null);
    setError(null);
  };
  const setDraft = patch => setEditing(current => current === null ? current : {
    index: current.index,
    draft: {
      ...current.draft,
      ...patch
    }
  });
  const setField = (fieldIndex, patch) => setEditing(current => {
    if (current === null) return current;
    return {
      index: current.index,
      draft: {
        ...current.draft,
        fields: current.draft.fields.map((entry, position) => position === fieldIndex ? {
          ...entry,
          ...patch
        } : entry)
      }
    };
  });
  const saveInterface = async () => {
    if (editing === null) return;
    setError(null);
    try {
      const next = mode === 'new' ? [...interfaces, editing.draft] : interfaces.map((entry, index) => index === editing.index ? editing.draft : entry);
      const normalized = await persist(next);
      setInterfaces(normalized);
      backToList();
    } catch (failure) {
      setError(failure);
      onError?.(failure);
    }
  };
  const removeInterface = index => {
    Modal.confirm({
      title: t('deleteInterfaceTitle'),
      content: t('deleteInterfaceConfirm'),
      okText: t('remove'),
      cancelText: t('cancel'),
      onOk: async () => {
        try {
          const next = interfaces.filter((_entry, position) => position !== index);
          const normalized = await persist(next);
          setInterfaces(normalized);
          if (normalized.length === 0) startNew();
        } catch (failure) {
          setError(failure);
        }
      },
      ...popupProps()
    });
  };
  const testInterface = async () => {
    if (editing === null) return;
    setError(null);
    setTested(null);
    try {
      const result = await store.call('platform/test', {
        platform: descriptorWith(mode === 'new' ? [...interfaces, editing.draft] : interfaces.map((entry, index) => index === editing.index ? editing.draft : entry)),
        interface: editing.draft.id
      });
      setTested(result);
    } catch (failure) {
      setError(failure);
    }
  };
  const title = `${t('sectionInterfaces')} · ${platformLabel}`;
  const headerActions = mode === 'list' ? undefined : <Button size="small" onClick={backToList}>{t('back')}</Button>;
  const footer = mode === 'list' ? <Space size={8}><Button size="small" onClick={requestClose}>{t('close')}</Button></Space> : <Space size={8}><Button size="small" onClick={backToList}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveInterface}>{t('save')}</Button></Space>;
  return <Modal visible title={title} className={DIALOG_CLASS} onCancel={mode === 'list' ? requestClose : backToList} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={footer}>{mode === 'list' ? null : <Button size="small" onClick={testInterface}>{t('test')}</Button>}</DialogFooter>} {...popupProps()}><div className={css.dialog}>{mode === 'list' ? <DialogSection title={t('sectionInterfaces')} hint={`${interfaces.length}`} actions={headerActions}>{interfaces.length === 0 ? <p className={css.empty}>{t('noInterfaces')}</p> : <div className={css.list}>{interfaces.map((entry, index) => <div key={`${entry.id}:${index}`} className={css.row}><div className={css.rowmain}><span className={css.rowtitle}>{entry.label || entry.id}</span><span className={css.rowmeta}>{`${entry.method} ${entry.path}`}</span></div><span className={css.rowcount}>{`${entry.fields.length} ${t('interfaceFields')}`}</span><div className={css.rowactions}><Button size="small" onClick={() => startEdit(index)}>{t('modeEdit')}</Button><RemoveButton label={t('removeInterface')} onClick={() => removeInterface(index)} /></div></div>)}</div>}<button type="button" className={css.addrow} onClick={startNew}>{`+ ${t('addInterface')}`}</button></DialogSection> : editing === null ? null : <><DialogSection title={t('sectionBasic')} actions={headerActions}><FieldGrid><Field label={t('fieldKey')} help={t('helpInterfaceId')}><Input size="small" value={editing.draft.id} onChange={value => setDraft({
            id: value
          })} /></Field><Field label={t('fieldLabel')} help={t('helpInterfaceLabel')}><Input size="small" value={editing.draft.label} onChange={value => setDraft({
            label: value
          })} /></Field><Field label={t('method')} help={t('helpMethod')}><Select size="small" style={{
            width: 96
          }} value={editing.draft.method} onChange={value => setDraft({
            method: value
          })} options={[{
            value: 'GET',
            label: 'GET'
          }, {
            value: 'POST',
            label: 'POST'
          }]} /></Field><Field label={t('interfacePath')} help={t('helpPath')}><Input size="small" value={editing.draft.path} onChange={value => setDraft({
            path: value
          })} /></Field></FieldGrid></DialogSection><DialogSection title={t('sectionValue')}><FieldGrid><Field label={t('interfaceQuery')} help={t('helpQuery')} wide><Input.TextArea autoSize={{
            minRows: 1,
            maxRows: 3
          }} value={editing.draft.query} onChange={value => setDraft({
            query: value
          })} /></Field><Field label={t('interfaceBody')} help={t('helpBody')} wide><Input.TextArea autoSize={{
            minRows: 1,
            maxRows: 3
          }} value={editing.draft.body} onChange={value => setDraft({
            body: value
          })} /></Field></FieldGrid></DialogSection><DialogSection title={t('interfaceFields')}><div className={css.fieldlist}>{editing.draft.fields.map((fieldEntry, fieldIndex) => <div key={fieldIndex} className={css.fieldrow}><Input size="small" value={fieldEntry.id} onChange={value => setField(fieldIndex, {
            id: value
          })} placeholder={t('fieldKey')} /><Input size="small" value={fieldEntry.label} onChange={value => setField(fieldIndex, {
            label: value
          })} placeholder={t('fieldLabel')} /><Select size="small" style={{
            width: 100
          }} value={fieldEntry.type} onChange={value => setField(fieldIndex, {
            type: value
          })} options={[{
            value: 'text',
            label: 'text'
          }, {
            value: 'boolean',
            label: 'boolean'
          }, {
            value: 'select',
            label: 'select'
          }]} />{fieldEntry.type === 'select' ? <Input size="small" value={fieldEntry.options} onChange={value => setField(fieldIndex, {
            options: value
          })} placeholder={t('fieldOptions')} /> : null}<RemoveButton label={t('remove')} onClick={() => setDraft({
            fields: editing.draft.fields.filter((_item, position) => position !== fieldIndex)
          })} /></div>)}</div><button type="button" className={css.addrow} onClick={() => setDraft({
            fields: [...editing.draft.fields, {
              id: '',
              label: '',
              type: 'text',
              options: ''
            }]
          })}>{`+ ${t('addField')}`}</button><p className={css.meta}>{`${t('fieldType')}: ${t('helpFieldType')} · ${t('fieldOptions')}: ${t('helpFieldOptions')}`}</p></DialogSection></>}{tested === null ? null : <Alert type={tested.status === 'ok' ? 'success' : 'warning'} content={<div className={css.result}><div>{`${t('testShape')}: ${tested.status}`}</div>{tested.shape ? <pre>{JSON.stringify(tested.shape)}</pre> : null}</div>} />}{error === null ? null : <Alert type="error" content={`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim()} />}</div></Modal>;
}