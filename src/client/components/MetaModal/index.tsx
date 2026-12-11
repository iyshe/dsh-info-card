/** Metadata editor dialog: create, edit, test and discard. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { field } from '../../ui/controls.tsx';
import { MetricValue } from '../Metric/index.tsx';
import { CredentialField } from '../CredentialField/index.tsx';
import { previewMetric } from '../../ui/preview.ts';
import kit from '../CardKit/kit.module.css';

const KIND_VALUES = ['currency', 'percent', 'tokens', 'credits', 'count', 'boolean', 'text', 'link'];
const DISPLAY_BY_KIND = {
  currency: ['text', 'badge', 'link'],
  percent: ['text', 'bar', 'badge'],
  tokens: ['text', 'badge', 'link'],
  credits: ['text', 'badge', 'link'],
  count: ['text', 'badge', 'link'],
  boolean: ['badge', 'switch'],
  text: ['text', 'badge'],
  link: ['link']
};

function blankDef() {
  return {
    id: `m${Date.now().toString(36).slice(-6)}`,
    label: '',
    preset: 'deepseek',
    interface: 'account-balance',
    fields: {
      includeBonus: true
    },
    format: {
      kind: 'currency'
    },
    display: {
      type: 'text',
      options: {}
    },
    extract: {
      value: '$'
    },
    link: {
      url: ''
    }
  };
}

function optionsFrom(values) {
  return values.map(value => ({
    value,
    label: value
  }));
}

export function MetaModal({
  ctx,
  store,
  t,
  active,
  definitions,
  def,
  onClose,
  onSaved,
  onError,
  error
}) {
  const editing = def !== undefined && def !== null;
  const [draft, setDraft] = useState(() => editing ? JSON.parse(JSON.stringify(def)) : blankDef());
  const initial = useRef(JSON.stringify(draft));
  const [testResult, setTestResult] = useState(null);
  const dirty = () => JSON.stringify(draft) !== initial.current;
  const set = patch => setDraft({
    ...draft,
    ...patch
  });
  const setExtract = patch => setDraft({
    ...draft,
    extract: {
      ...draft.extract,
      ...patch
    }
  });
  const setDisplay = patch => setDraft({
    ...draft,
    display: {
      ...draft.display,
      ...patch
    }
  });
  const setOptions = patch => setDraft({
    ...draft,
    display: {
      ...draft.display,
      options: {
        ...(draft.display.options ?? {}),
        ...patch
      }
    }
  });
  const setRequest = patch => setDraft({
    ...draft,
    request: {
      ...(draft.request ?? {}),
      ...patch
    }
  });
  const setAuth = patch => setDraft({
    ...draft,
    request: {
      ...(draft.request ?? {}),
      auth: {
        ...(draft.request?.auth ?? {}),
        ...patch
      }
    }
  });
  const requestClose = () => {
    if (!dirty()) {
      onClose();
      return;
    }
    Modal.confirm({
      title: t('discardTitle'),
      content: t('discardContent'),
      okText: t('discardOk'),
      cancelText: t('keepEditing'),
      onOk: () => onClose(),
      ...popupProps()
    });
  };
  const saveDraft = async () => {
    onError(null);
    try {
      await store.call(editing ? 'update' : 'define', editing ? {
        id: draft.id,
        def: draft
      } : {
        def: draft
      });
      await store.loadDefinitions();
      await store.loadSnapshot('snapshot');
      onSaved();
    } catch (failure) {
      onError(failure);
    }
  };
  const testDraft = async () => {
    setTestResult(null);
    onError(null);
    try {
      const result = await store.call('test', {
        def: draft,
        locale: store.locale?.() ?? 'en'
      });
      setTestResult(result);
    } catch (failure) {
      onError(failure);
    }
  };
  const custom = draft.preset === 'custom';
  const kind = draft.format.kind;
  const derive = draft.extract?.derive ?? 'value';
  const authType = draft.request?.auth?.type ?? 'none';
  const presetOptions = definitions.presets.map(preset => ({
    value: preset.id,
    label: preset.label[active.startsWith('zh') ? 'zh' : 'en'] ?? preset.id
  }));
  const currentPreset = definitions.presets.find(preset => preset.id === draft.preset);
  const interfaceOptions = (currentPreset?.interfaces ?? []).map(entry => ({
    value: entry.id,
    label: entry.label[active.startsWith('zh') ? 'zh' : 'en'] ?? entry.id
  }));
  const showsLimit = !['boolean', 'text', 'link'].includes(kind);
  const errorText = error ? `${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim() : '';
  const testText = testResult ? `${t('testResult')}: ${testResult.status}${testResult.values?.length ? ` · ${testResult.values.map(value => value.text).join(' / ')}` : ''}` : '';
  const title = editing ? t('metaEditTitle') : t('metaCreateTitle');
  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))'
  }} footer={<Space size={8}><Button size="small" onClick={testDraft}>{t('test')}</Button><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveDraft}>{t('save')}</Button></Space>} {...popupProps()}><div className={kit.form}>{field(t('label'), <Input size="small" value={draft.label} maxLength={40} onChange={value => set({
        label: value
      })} />)}{field(t('preset'), <Select size="small" value={draft.preset} onChange={value => set({
        preset: value,
        interface: undefined
      })} options={presetOptions} />)}{custom ? null : field(t('interfaceName'), <Select size="small" value={draft.interface ?? ''} onChange={value => set({
        interface: value
      })} options={interfaceOptions} />)}{custom ? field(t('url'), <Input size="small" value={draft.request?.url ?? ''} onChange={value => setRequest({
        url: value
      })} />) : null}{custom ? field(t('method'), <Select size="small" value={draft.request?.method ?? 'GET'} onChange={value => setRequest({
        method: value
      })} options={[{
        value: 'GET',
        label: 'GET'
      }, {
        value: 'POST',
        label: 'POST'
      }]} />) : null}{custom ? field(t('authType'), <Select size="small" value={authType} onChange={value => setAuth({
        type: value
      })} options={optionsFrom(['none', 'bearer', 'header', 'basic', 'query'])} />) : null}{custom && authType !== 'none' ? field(t('authRef'), <Input size="small" value={draft.request?.auth?.ref ?? ''} onChange={value => setAuth({
        ref: value
      })} />) : null}{custom && ['header', 'query'].includes(authType) ? field(t('headerName'), <Input size="small" value={draft.request?.auth?.name ?? ''} onChange={value => setAuth({
        name: value
      })} />) : null}{custom && authType !== 'none' ? <div key="credential" style={{
        gridColumn: '1 / -1'
      }}><CredentialField ctx={ctx} refName={draft.request?.auth?.ref} t={t} /></div> : null}{field(t('dataKind'), <Select size="small" value={kind} onChange={value => set({
        format: {
          ...draft.format,
          kind: value
        },
        display: {
          type: DISPLAY_BY_KIND[value][0],
          options: draft.display.options ?? {}
        }
      })} options={optionsFrom(KIND_VALUES)} />)}{field(t('displayType'), <Select size="small" value={draft.display.type} onChange={value => setDisplay({
        type: value
      })} options={optionsFrom(DISPLAY_BY_KIND[kind] ?? ['text'])} />)}{kind === 'link' ? field(t('linkUrl'), <Input size="small" value={draft.link?.url ?? ''} onChange={value => set({
        link: {
          url: value
        }
      })} />) : field(t('valuePath'), <Input size="small" value={draft.extract?.value ?? ''} onChange={value => setExtract({
        value
      })} />)}{showsLimit ? field(t('limitPath'), <Input size="small" value={draft.extract?.limit ?? ''} onChange={value => setExtract({
        limit: value
      })} />) : null}{kind === 'link' ? null : field(t('derive'), <Select size="small" value={derive} onChange={value => setExtract({
        derive: value
      })} options={optionsFrom(kind === 'percent' ? ['ratio', 'remainingPercent'] : ['value', 'remaining', 'sum'])} />)}{field(t('decimals'), <InputNumber size="small" min={0} max={4} value={draft.display.options?.decimals} onChange={value => setOptions({
        decimals: value
      })} />)}{draft.display.type === 'bar' ? field(t('barHeight'), <InputNumber size="small" min={2} max={12} value={draft.display.options?.height} onChange={value => setOptions({
        height: value
      })} />) : null}{draft.display.type === 'bar' || draft.display.type === 'badge' ? field(t('thresholds'), <Input size="small" value={(draft.display.options?.thresholds ?? []).join(',')} onChange={value => setOptions({
        thresholds: value.split(',').map(entry => Number(entry.trim())).filter(entry => Number.isFinite(entry))
      })} />) : null}{draft.display.type === 'bar' ? field(t('showRemaining'), <Checkbox checked={draft.display.options?.showRemaining === true} onChange={checked => setOptions({
        showRemaining: checked
      })} />) : null}{draft.display.type === 'bar' ? field(t('showReset'), <Checkbox checked={draft.display.options?.showReset === true} onChange={checked => setOptions({
        showReset: checked
      })} />) : null}{draft.display.type === 'switch' ? field(t('onLabel'), <Input size="small" value={draft.display.options?.onLabel ?? ''} onChange={value => setOptions({
        onLabel: value
      })} />) : null}{draft.display.type === 'switch' ? field(t('offLabel'), <Input size="small" value={draft.display.options?.offLabel ?? ''} onChange={value => setOptions({
        offLabel: value
      })} />) : null}<div className={kit.inline} style={{
        gridColumn: '1 / -1',
        gap: 8,
        alignItems: 'center'
      }}><span className={kit.hint}>{t('preview')}</span><span className={kit.chip} style={{
          cursor: 'default',
          pointerEvents: 'none'
        }}><MetricValue metric={previewMetric(draft)} inline t={t} now={Date.now()} card={{}} /></span></div>{errorText === '' ? null : <div style={{
        gridColumn: '1 / -1'
      }}><Alert type="error" content={errorText} /></div>}{testText === '' ? null : <div style={{
        gridColumn: '1 / -1'
      }}><Alert type={testResult.status === 'ok' ? 'success' : 'warning'} content={testResult.shape ? <><div>{testText}</div><pre style={{
            margin: 0,
            whiteSpace: 'pre-wrap'
          }}>{JSON.stringify(testResult.shape)}</pre></> : testText} /></div>}</div></Modal>;
}