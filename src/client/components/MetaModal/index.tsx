/** Metadata editor dialog: data source, value, display and refresh — grouped into quiet sections. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { MetricValue } from '../Metric/index.tsx';
import { previewMetric } from '../../ui/preview.ts';
import css from './index.module.css';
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
    },
    refresh: {
      intervalSec: 300
    }
  };
}

function optionsFrom(values) {
  return values.map(value => ({
    value,
    label: value
  }));
}

function localized(value, active) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return value[active.startsWith('zh') ? 'zh' : 'en'] ?? value.en ?? '';
  return String(value);
}

function defaultFields(iface) {
  const fields = {};
  for (const entry of iface?.fields ?? []) {
    fields[entry.id] = entry.type === 'boolean' ? false : entry.type === 'select' ? (entry.options?.[0] ?? '') : '';
  }
  return fields;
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
  const [draft, setDraft] = useState(() => {
    if (!editing) return blankDef();
    const clone = JSON.parse(JSON.stringify(def));
    clone.refresh = clone.refresh ?? {
      intervalSec: 300
    };
    clone.fields = clone.fields ?? {};
    return clone;
  });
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
  const setField = (key, value) => setDraft({
    ...draft,
    fields: {
      ...(draft.fields ?? {}),
      [key]: value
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
    const payload = {
      ...draft,
      fields: draft.fields ?? {}
    };
    if (payload.format?.live !== undefined) delete payload.refresh;else if (payload.refresh === undefined) payload.refresh = {
      intervalSec: 300
    };
    try {
      await store.call(editing ? 'update' : 'define', editing ? {
        id: payload.id,
        def: payload
      } : {
        def: payload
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
        def: {
          ...draft,
          fields: draft.fields ?? {}
        },
        locale: store.locale?.() ?? 'en'
      });
      setTestResult(result);
    } catch (failure) {
      onError(failure);
    }
  };
  const kind = draft.format.kind;
  const derive = draft.extract?.derive ?? 'value';
  const platforms = definitions.platforms ?? definitions.presets ?? [];
  const platformOptions = platforms.map(platform => ({
    value: platform.id,
    label: localized(platform.label, active) || platform.id
  }));
  const currentPlatform = platforms.find(platform => platform.id === draft.preset);
  const interfaceOptions = (currentPlatform?.interfaces ?? []).map(entry => ({
    value: entry.id,
    label: localized(entry.label, active) || entry.id
  }));
  const currentInterface = (currentPlatform?.interfaces ?? []).find(entry => entry.id === draft.interface);
  const showsLimit = !['boolean', 'text', 'link'].includes(kind);
  const live = draft.format?.live !== undefined;
  const shaped = currentInterface?.shaped === true;
  const errorText = error ? `${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim() : '';
  const testText = testResult ? `${t('testResult')}: ${testResult.status}${testResult.values?.length ? ` · ${testResult.values.map(value => value.text).join(' / ')}` : ''}` : '';
  const title = editing ? t('metaEditTitle') : t('metaCreateTitle');
  const pickPlatform = value => set({
    preset: value,
    interface: undefined,
    fields: {}
  });
  const pickInterface = value => {
    const iface = (currentPlatform?.interfaces ?? []).find(entry => entry.id === value);
    set({
      interface: value,
      fields: defaultFields(iface)
    });
  };
  const fieldControl = entry => {
    const value = (draft.fields ?? {})[entry.id];
    if (entry.type === 'boolean') return <Checkbox checked={value === true} onChange={checked => setField(entry.id, checked)} />;
    if (entry.type === 'select') {
      const options = (entry.options ?? []).map(option => ({
        value: option,
        label: localized(entry.optionLabels?.[option], active) || option
      }));
      return <Select size="small" value={value ?? entry.options?.[0]} onChange={next => setField(entry.id, next)} options={options} />;
    }
    return <Input size="small" value={typeof value === 'string' ? value : ''} onChange={next => setField(entry.id, next)} />;
  };
  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveDraft}>{t('save')}</Button></Space>}><Button size="small" onClick={testDraft}>{t('test')}</Button></DialogFooter>} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid columns={1}><Field label={t('label')} help={t('helpMetaName')}><Input size="small" value={draft.label} maxLength={40} onChange={value => set({
        label: value
      })} /></Field></FieldGrid></DialogSection><DialogSection title={t('sectionSource')}>{currentPlatform === undefined ? <div className={css.missing}>{t('platformMissing')}</div> : null}<FieldGrid><Field label={t('preset')} help={t('helpMetaPlatform')}><Select size="small" value={draft.preset} onChange={pickPlatform} options={platformOptions} placeholder={t('choosePlatform')} /></Field><Field label={t('interfaceName')} help={t('helpMetaInterface')}><Select size="small" value={draft.interface ?? ''} onChange={pickInterface} options={interfaceOptions} placeholder={t('chooseInterface')} disabled={currentPlatform === undefined} /></Field>{(currentInterface?.fields ?? []).map(entry => <Field key={entry.id} label={localized(entry.label, active) || entry.id} help={entry.id === 'includeBonus' ? t('helpIncludeBonus') : undefined}>{fieldControl(entry)}</Field>)}</FieldGrid></DialogSection><DialogSection title={t('sectionValue')}><FieldGrid><Field label={t('dataKind')} help={t('helpDataKind')}><Select size="small" value={kind} onChange={value => set({
        format: {
          ...draft.format,
          kind: value
        },
        display: {
          type: DISPLAY_BY_KIND[value][0],
          options: draft.display.options ?? {}
        }
      })} options={optionsFrom(KIND_VALUES)} /></Field><Field label={t('displayType')} help={t('helpDisplayType')}><Select size="small" value={draft.display.type} onChange={value => setDisplay({
        type: value
      })} options={optionsFrom(DISPLAY_BY_KIND[kind] ?? ['text'])} /></Field>{kind === 'link' ? <Field label={t('linkUrl')} wide help={t('helpLinkUrl')}><Input size="small" value={draft.link?.url ?? ''} onChange={value => set({
        link: {
          url: value
        }
      })} /></Field> : shaped ? null : <Field label={t('valuePath')} wide help={t('helpValuePath')}><Input size="small" value={draft.extract?.value ?? ''} onChange={value => setExtract({
        value
      })} /></Field>}{showsLimit ? <Field label={t('limitPath')} wide help={t('helpLimitPath')}><Input size="small" value={draft.extract?.limit ?? ''} onChange={value => setExtract({
        limit: value
      })} /></Field> : null}{kind === 'link' || shaped ? null : <Field label={t('derive')} help={t('helpDerive')}><Select size="small" value={derive} onChange={value => setExtract({
        derive: value
      })} options={optionsFrom(kind === 'percent' ? ['ratio', 'remainingPercent'] : ['value', 'remaining', 'sum'])} /></Field>}</FieldGrid></DialogSection><DialogSection title={t('sectionDisplay')}><FieldGrid><Field label={t('decimals')} help={t('helpDecimals')}><InputNumber size="small" style={{
        width: 96
      }} min={0} max={4} value={draft.display.options?.decimals} onChange={value => setOptions({
        decimals: value
      })} /></Field>{draft.display.type === 'bar' ? <Field label={t('barHeight')} help={t('helpBarHeight')}><InputNumber size="small" style={{
        width: 96
      }} min={2} max={12} value={draft.display.options?.height} onChange={value => setOptions({
        height: value
      })} /></Field> : null}{draft.display.type === 'bar' || draft.display.type === 'badge' ? <Field label={t('thresholds')} wide help={t('helpThresholds')}><Input size="small" value={(draft.display.options?.thresholds ?? []).join(',')} onChange={value => setOptions({
        thresholds: value.split(',').map(entry => Number(entry.trim())).filter(entry => Number.isFinite(entry))
      })} /></Field> : null}{draft.display.type === 'bar' ? <Field label={t('showRemaining')} help={t('helpShowRemaining')}><Checkbox checked={draft.display.options?.showRemaining === true} onChange={checked => setOptions({
        showRemaining: checked
      })} /></Field> : null}{draft.display.type === 'bar' ? <Field label={t('showReset')} help={t('helpShowReset')}><Checkbox checked={draft.display.options?.showReset === true} onChange={checked => setOptions({
        showReset: checked
      })} /></Field> : null}{draft.display.type === 'switch' ? <Field label={t('onLabel')} help={t('helpOnLabel')}><Input size="small" value={draft.display.options?.onLabel ?? ''} onChange={value => setOptions({
        onLabel: value
      })} /></Field> : null}{draft.display.type === 'switch' ? <Field label={t('offLabel')} help={t('helpOffLabel')}><Input size="small" value={draft.display.options?.offLabel ?? ''} onChange={value => setOptions({
        offLabel: value
      })} /></Field> : null}</FieldGrid></DialogSection>{live ? null : <DialogSection title={t('sectionRefreshMeta')}><FieldGrid><Field label={t('refreshInterval')} help={t('helpMetaRefresh')}><InputNumber size="small" style={{
        width: 120
      }} min={30} max={86400} step={30} value={draft.refresh?.intervalSec ?? 300} onChange={value => set({
        refresh: {
          intervalSec: value
        }
      })} /></Field></FieldGrid></DialogSection>}<DialogSection title={t('preview')}><div className={css.preview}><span className={kit.chip}><MetricValue metric={previewMetric(draft)} inline t={t} now={Date.now()} card={{}} /></span></div></DialogSection>{errorText === '' ? null : <Alert type="error" content={errorText} />}{testText === '' ? null : <Alert type={testResult.status === 'ok' ? 'success' : 'warning'} content={<div className={css.testresult}><div>{testText}</div>{testResult.shape ? <pre>{JSON.stringify(testResult.shape)}</pre> : null}</div>} />}</div></Modal>;
}