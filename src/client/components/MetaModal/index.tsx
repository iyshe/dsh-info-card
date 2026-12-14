/** Metadata editor dialog: data source, value, display and refresh — grouped into quiet sections. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { MetricValue } from '../Metric/index.tsx';
import { ReferenceInput } from '../ReferenceInput/index.tsx';
import { previewMetric } from '../../ui/preview.ts';
import { isReference, wouldCreateCycle } from '../../app/references.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

const KIND_VALUES = ['currency', 'percent', 'tokens', 'credits', 'count', 'boolean', 'text', 'link'];
const KIND_LABELS: Record<string, string> = {
  currency: 'kindCurrency',
  percent: 'kindPercent',
  tokens: 'kindTokens',
  credits: 'kindCredits',
  count: 'kindCount',
  boolean: 'kindBoolean',
  text: 'kindText',
  link: 'kindLink'
};
const DISPLAY_LABELS: Record<string, string> = {
  text: 'displayText',
  bar: 'displayBar',
  badge: 'displayBadge',
  switch: 'displaySwitch',
  link: 'displayLink'
};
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
    preset: '',
    interface: undefined,
    fields: {},
    request: {
      method: 'GET',
      path: '/',
      query: '',
      body: ''
    },
    format: {
      kind: 'text'
    },
    display: {
      type: 'text',
      options: {}
    },
    extract: {
      value: '$'
    },
    refresh: {
      intervalSec: 300
    }
  };
}

/** Draft form: query/body are JSON text so the fields stay editable. */
function requestDraftOf(request) {
  return {
    method: request?.method ?? 'GET',
    path: request?.path ?? '/',
    query: request?.query === undefined ? '' : JSON.stringify(request.query, null, 2),
    body: request?.body === undefined ? '' : JSON.stringify(request.body, null, 2)
  };
}

/**
 * Turn the draft request into its stored shape.
 * @returns {Record<string, any>|undefined} undefined when the JSON is invalid.
 */
function requestPayloadOf(request) {
  const next = {
    method: request?.method === 'POST' ? 'POST' : 'GET',
    path: typeof request?.path === 'string' && request.path.trim() !== '' ? request.path.trim() : '/'
  };
  for (const key of ['query', 'body']) {
    const text = typeof request?.[key] === 'string' ? request[key].trim() : '';
    if (text === '') continue;
    try {
      next[key] = JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  return next;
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
  state,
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
    clone.request = requestDraftOf(clone.request);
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
  const setField = (key, value) => {
    const next = {
      ...draft,
      fields: {
        ...(draft.fields ?? {}),
        [key]: value
      }
    };
    // A readout may tie a value to the semantics it produces (cost vs tokens).
    const platform = (definitions.platforms ?? definitions.presets ?? []).find(entry => entry.id === draft.preset);
    const formats = platform?.interfaces?.find(entry => entry.id === draft.interface)?.defaults?.formatByField?.[key];
    if (formats !== undefined && formats[value] !== undefined) {
      next.format = { ...formats[value] };
      next.display = {
        ...(next.display ?? { type: 'text' }),
        options: { ...(next.display?.options ?? {}) }
      };
    }
    setDraft(next);
  };
  const setRequest = patch => setDraft({
    ...draft,
    request: {
      ...(draft.request ?? {}),
      ...patch
    }
  });
  const methods = [{
    value: 'GET',
    label: 'GET'
  }, {
    value: 'POST',
    label: 'POST'
  }];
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
  const platformOf = id => (definitions.platforms ?? definitions.presets ?? []).find(entry => entry.id === id);
  const payloadOf = base => {
    const payload = {
      ...base,
      fields: base.fields ?? {}
    };
    if ((platformOf(base.preset)?.interfaces ?? []).length > 0) {
      delete payload.request;
    } else {
      const request = requestPayloadOf(base.request);
      if (request === undefined) return undefined;
      delete payload.interface;
      delete payload.fields;
      payload.request = request;
    }
    return payload;
  };
  const saveDraft = async () => {
    onError(null);
    const payload = payloadOf(draft);
    if (payload === undefined) {
      onError(Object.assign(new Error(t('invalidRequestJson')), {
        code: 'invalid-request'
      }));
      return;
    }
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
    const payload = payloadOf(draft);
    if (payload === undefined) {
      onError(Object.assign(new Error(t('invalidRequestJson')), {
        code: 'invalid-request'
      }));
      return;
    }
    try {
      const result = await store.call('test', {
        def: payload,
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
  const sourceDefs = definitions.defs ?? [];
  const metricsById: Map<string, Record<string, any>> = new Map((state?.snapshot?.metrics ?? []).map(metric => [metric.id, metric]));
  const donorGraph = [...sourceDefs.filter(entry => entry.id !== draft.id), draft];
  const eligibleDonors = sourceDefs.filter(candidate => candidate.id !== draft.id
    && candidate.format?.kind !== 'link'
    && !wouldCreateCycle(donorGraph, draft.id, candidate.id));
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
  const hasInterfaces = (currentPlatform?.interfaces ?? []).length > 0;
  const shaped = currentInterface?.shaped === true;
  const showsLimit = !['boolean', 'text', 'link'].includes(kind) && !shaped;
  const live = draft.format?.live !== undefined;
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
    const patch: Record<string, any> = {
      interface: value,
      fields: defaultFields(iface)
    };
    // An adapter readout declares the semantics it produces; apply them once so
    // a newly picked Coding Plan window is a percentage bar, not raw text.
    if (iface?.defaults?.format !== undefined) patch.format = { ...iface.defaults.format };
    if (iface?.defaults?.display !== undefined) {
      patch.display = {
        ...iface.defaults.display,
        options: { ...(iface.defaults.display.options ?? {}) }
      };
    }
    set(patch);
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
    if (entry.type === 'text') {
      const referenced = isReference(value);
      const refId = referenced ? value.ref : undefined;
      const donor = refId === undefined ? undefined : sourceDefs.find(candidate => candidate.id === refId);
      const donorMetric = refId === undefined ? undefined : metricsById.get(refId);
      const donorText = donorMetric !== undefined && typeof donorMetric.text === 'string' && donorMetric.text !== '—' && donorMetric.text.trim() !== ''
        ? donorMetric.text
        : undefined;
      return <div className={css.fieldstack}>
        <ReferenceInput value={value} onChange={next => setField(entry.id, next)} donors={eligibleDonors} allDefs={sourceDefs} platforms={platforms} active={active} t={t} />
        {referenced && donor === undefined ? <span className={css.fieldnote} data-tone="warn">{t('referenceMissing')}</span> : null}
        {referenced && donor !== undefined && donorText === undefined ? <span className={css.fieldnote}>{t('referenceUnavailable')}</span> : null}
        {referenced && donorText !== undefined ? <span className={css.fieldnote}>{`${t('referenceCurrent')}: ${donorText}`}</span> : null}
        {!referenced ? <span className={css.fieldnote}>{t('referenceHint')}</span> : null}
      </div>;
    }
    return <Input size="small" value={typeof value === 'string' ? value : ''} onChange={next => setField(entry.id, next)} />;
  };
  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))'
  }} footer={<DialogFooter actions={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveDraft}>{t('save')}</Button></Space>}><Button size="small" onClick={testDraft}>{t('test')}</Button></DialogFooter>} {...popupProps()}><div className={css.dialog}><DialogSection title={t('sectionBasic')}><FieldGrid columns={1}><Field label={t('label')} help={t('helpMetaName')}><Input size="small" value={draft.label} maxLength={40} onChange={value => set({
        label: value
      })} /></Field></FieldGrid></DialogSection><DialogSection title={t('sectionSource')}>{draft.preset !== '' && currentPlatform === undefined ? <div className={css.missing}>{t('platformMissing')}</div> : null}<FieldGrid><Field label={t('preset')} help={t('helpMetaPlatform')}><Select size="small" value={draft.preset} onChange={pickPlatform} options={platformOptions} placeholder={t('choosePlatform')} /></Field>{hasInterfaces ? <Field label={t('readoutName')} help={t('helpMetaReadout')}><Select size="small" value={draft.interface ?? ''} onChange={pickInterface} options={interfaceOptions} placeholder={t('chooseReadout')} disabled={currentPlatform === undefined} /></Field> : null}{hasInterfaces ? (currentInterface?.fields ?? []).map(entry => <Field key={entry.id} label={localized(entry.label, active) || entry.id} help={entry.id === 'includeBonus' ? t('helpIncludeBonus') : undefined}>{fieldControl(entry)}</Field>) : null}{hasInterfaces || currentPlatform === undefined ? null : <><Field label={t('requestMethod')} help={t('helpRequestMethod')}><Select size="small" value={draft.request?.method ?? 'GET'} onChange={value => setRequest({
        method: value
      })} options={methods} /></Field><Field label={t('requestPath')} wide help={t('helpRequestPath')}><Input size="small" value={draft.request?.path ?? '/'} onChange={value => setRequest({
        path: value
      })} /></Field><Field label={t('requestQuery')} wide help={t('helpRequestQuery')}><Input.TextArea rows={2} value={draft.request?.query ?? ''} onChange={value => setRequest({
        query: value
      })} /></Field><Field label={t('requestBody')} wide help={t('helpRequestBody')}><Input.TextArea rows={2} value={draft.request?.body ?? ''} onChange={value => setRequest({
        body: value
      })} /></Field></>}</FieldGrid></DialogSection><DialogSection title={t('sectionValue')}><FieldGrid><Field label={t('dataKind')} help={t('helpDataKind')}><Select size="small" value={kind} onChange={value => set({
        format: {
          ...draft.format,
          kind: value
        },
        display: {
          type: DISPLAY_BY_KIND[value][0],
          options: draft.display.options ?? {}
        }
      })} options={KIND_VALUES.map(value => ({ value, label: t(KIND_LABELS[value]) }))} /></Field><Field label={t('displayType')} help={t('helpDisplayType')}><Select size="small" value={draft.display.type} onChange={value => setDisplay({
        type: value
      })} options={(DISPLAY_BY_KIND[kind] ?? ['text']).map(value => ({ value, label: t(DISPLAY_LABELS[value]) }))} /></Field>{kind === 'link' ? <Field label={t('linkUrl')} wide help={t('helpLinkUrl')}><Input size="small" value={draft.link?.url ?? ''} onChange={value => set({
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
