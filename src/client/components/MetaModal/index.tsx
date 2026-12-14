/** Metadata editor dialog: expression or request values, display and refresh. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { MetricValue } from '../Metric/index.tsx';
import { ExpressionInput } from '../ExpressionInput/index.tsx';
import { previewMetric } from '../../ui/preview.ts';
import { localized } from '../../app/platform.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

const KIND_VALUES = ['currency', 'percent', 'tokens', 'credits', 'count', 'boolean', 'text', 'link'];
const KIND_LABELS = {
  currency: 'kindCurrency', percent: 'kindPercent', tokens: 'kindTokens', credits: 'kindCredits',
  count: 'kindCount', boolean: 'kindBoolean', text: 'kindText', link: 'kindLink',
};
const DISPLAY_LABELS = { text: 'displayText', bar: 'displayBar', badge: 'displayBadge', switch: 'displaySwitch', link: 'displayLink' };
const DISPLAY_BY_KIND = {
  currency: ['text', 'badge', 'link'], percent: ['text', 'bar', 'badge'], tokens: ['text', 'badge', 'link'],
  credits: ['text', 'badge', 'link'], count: ['text', 'badge', 'link'], boolean: ['badge', 'switch'],
  text: ['text', 'badge'], link: ['link'],
};

function blankDef() {
  return {
    id: `m${Date.now().toString(36).slice(-6)}`,
    label: '',
    platform: '',
    valueMode: 'expression',
    expression: '',
    request: { method: 'GET', url: '', headersText: '', queryText: '', bodyText: '', acceptTextJson: false },
    sign: { scheme: '', credentialsText: '{}', optionsText: '{}' },
    link: { url: '' },
    format: { kind: 'text' },
    display: { type: 'text', options: {} },
    extract: { value: '' },
    refresh: { intervalSec: 300 },
  };
}

function textOfJson(value) {
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

function parseJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return undefined;
  return JSON.parse(text);
}

function draftOf(def) {
  const base = blankDef();
  if (def === undefined || def === null) return base;
  const value = def.value ?? {};
  const isRequest = value.kind === 'request';
  return {
    ...base,
    id: def.id,
    label: def.label,
    platform: def.platform ?? '',
    valueMode: isRequest ? 'request' : 'expression',
    expression: value.kind === 'expression' ? value.expression ?? '' : '',
    request: {
      method: isRequest ? value.method ?? 'GET' : 'GET',
      url: isRequest ? value.url ?? '' : '',
      headersText: isRequest ? textOfJson(value.headers) : '',
      queryText: isRequest ? textOfJson(value.query) : '',
      bodyText: isRequest ? textOfJson(value.body) : '',
      acceptTextJson: isRequest ? value.acceptTextJson === true : false,
    },
    sign: {
      scheme: def.sign?.scheme ?? '',
      credentialsText: textOfJson(def.sign?.credentials ?? {}),
      optionsText: textOfJson(def.sign?.options ?? {}),
    },
    link: def.link ? { url: def.link.url ?? '' } : { url: '' },
    extract: { ...(def.extract ?? { value: '' }) },
    format: { ...(def.format ?? { kind: 'text' }) },
    display: { ...(def.display ?? { type: 'text', options: {} }) },
    refresh: { ...(def.refresh ?? { intervalSec: 300 }) },
  };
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
  error,
}) {
  const editing = def !== undefined && def !== null;
  const [draft, setDraft] = useState(() => draftOf(def));
  const initial = useRef(JSON.stringify(draft));
  const [testResult, setTestResult] = useState(null);
  const dirty = () => JSON.stringify(draft) !== initial.current;
  const set = patch => setDraft({ ...draft, ...patch });
  const setExtract = patch => setDraft({ ...draft, extract: { ...draft.extract, ...patch } });
  const setDisplay = patch => setDraft({ ...draft, display: { ...draft.display, ...patch } });
  const setOptions = patch => setDraft({ ...draft, display: { ...draft.display, options: { ...(draft.display.options ?? {}), ...patch } } });
  const setRequest = patch => setDraft({ ...draft, request: { ...draft.request, ...patch } });
  const setSign = patch => setDraft({ ...draft, sign: { ...draft.sign, ...patch } });

  const platforms = definitions?.platforms ?? definitions?.presets ?? [];
  const functions = definitions?.functions ?? [];
  const signers = definitions?.signers ?? [];
  const currentPlatform = platforms.find(platform => platform.id === draft.platform);
  const kind = draft.format.kind;
  const link = kind === 'link';
  const derive = draft.extract?.derive ?? 'value';
  const live = draft.format?.live !== undefined;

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
      ...popupProps(),
    });
  };

  const formatOf = base => {
    const format = { ...(base.format ?? { kind: 'text' }) };
    const template = typeof format.template === 'string' ? format.template.trim() : '';
    if (format.kind === 'text' && template !== '') format.template = template;
    else delete format.template;
    return format;
  };

  const payloadOf = base => {
    const format = formatOf(base);
    if (format.kind === 'link') {
      return {
        id: base.id,
        label: base.label,
        platform: base.platform,
        link: base.link,
        format,
        display: base.display,
      };
    }
    const payload: any = { id: base.id, label: base.label, platform: base.platform, format, display: base.display };
    if (format.live === undefined) payload.refresh = base.refresh ?? { intervalSec: 300 };

    if (base.valueMode === 'request') {
      const request: Record<string, any> = { method: base.request.method === 'POST' ? 'POST' : 'GET', url: String(base.request.url ?? '').trim() };
      for (const [field, text] of [['headers', base.request.headersText], ['query', base.request.queryText], ['body', base.request.bodyText]]) {
        const parsed = parseJson(text);
        if (parsed !== undefined) request[field] = parsed;
      }
      if (base.request.acceptTextJson === true) request.acceptTextJson = true;
      payload.value = { kind: 'request', ...request };
      if (base.extract !== undefined) payload.extract = base.extract;
      if (base.sign?.scheme) {
        payload.sign = { scheme: base.sign.scheme };
        const credentials = parseJson(base.sign.credentialsText);
        const options = parseJson(base.sign.optionsText);
        if (credentials !== undefined) payload.sign.credentials = credentials;
        if (options !== undefined) payload.sign.options = options;
      }
      return payload;
    }
    payload.value = { kind: 'expression', expression: String(base.expression ?? '').trim() };
    return payload;
  };

  const saveDraft = async () => {
    onError(null);
    let payload
    try {
      payload = payloadOf(draft);
    } catch (failure) {
      onError(Object.assign(new Error(t('invalidRequestJson')), { code: 'invalid-json' }));
      return;
    }
    try {
      await store.call(editing ? 'update' : 'define', editing ? { id: payload.id, def: payload } : { def: payload });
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
    let payload
    try {
      payload = payloadOf(draft);
    } catch (failure) {
      onError(Object.assign(new Error(t('invalidRequestJson')), { code: 'invalid-json' }));
      return;
    }
    try {
      const result = await store.call('test', { def: payload, locale: store.locale?.() ?? 'en' });
      setTestResult(result);
    } catch (failure) {
      onError(failure);
    }
  };

  const platformOptions = platforms.map(platform => ({ value: platform.id, label: localized(platform.label, active) || platform.id }));
  const signerOptions = signers.map(entry => ({ value: entry.id, label: entry.label }));
  const errorText = error ? `${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim() : '';
  const testText = testResult ? `${t('testResult')}: ${testResult.status}${testResult.values?.length ? ` · ${testResult.values.map(value => value.text).join(' / ')}` : ''}` : '';
  const title = editing ? t('metaEditTitle') : t('metaCreateTitle');

  const sourceFields = () => {
    if (currentPlatform === undefined) return null;
    if (draft.valueMode === 'expression') {
      return <Field label={t('expressionLabel')} wide help={t('helpParamType')}>
        <ExpressionInput
          value={draft.expression}
          onChange={value => set({ expression: value })}
          functions={functions}
          platforms={platforms}
          t={t}
        />
      </Field>;
    }
    return <>
      <Field label={t('requestMethod')} help={t('helpRequestMethod')}>
        <Select size="small" value={draft.request.method} onChange={value => setRequest({ method: value })} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} />
      </Field>
      <Field label={t('requestUrl')} wide help={t('helpRequestUrl')}>
        <Input size="small" value={draft.request.url} onChange={value => setRequest({ url: value })} placeholder="https://api.example.com/v1/balance?region={param:region}" />
      </Field>
      <Field label={t('requestHeaders')} wide>
        <Input.TextArea rows={2} value={draft.request.headersText} onChange={value => setRequest({ headersText: value })} />
      </Field>
      <Field label={t('requestQuery')} wide help={t('helpRequestQuery')}>
        <Input.TextArea rows={2} value={draft.request.queryText} onChange={value => setRequest({ queryText: value })} />
      </Field>
      <Field label={t('requestBody')} wide help={t('helpRequestBody')}>
        <Input.TextArea rows={2} value={draft.request.bodyText} onChange={value => setRequest({ bodyText: value })} />
      </Field>
      <Field label={t('acceptTextJson')} wide help={t('helpAcceptTextJson')}>
        <Checkbox checked={draft.request.acceptTextJson === true} onChange={checked => setRequest({ acceptTextJson: checked })} />
      </Field>
      <Field label={t('signScheme')} help={t('signOptions')}>
        <Select size="small" value={draft.sign.scheme} onChange={value => setSign({ scheme: value })} options={signerOptions} allowClear placeholder="—" />
      </Field>
      {draft.sign.scheme ? <>
        <Field label={t('signCredentials')} wide help={t('helpSignCredentials')}>
          <Input.TextArea rows={2} value={draft.sign.credentialsText} onChange={value => setSign({ credentialsText: value })} />
        </Field>
        <Field label={t('signOptions')} wide help={t('helpSignOptions')}>
          <Input.TextArea rows={2} value={draft.sign.optionsText} onChange={value => setSign({ optionsText: value })} />
        </Field>
      </> : null}
    </>;
  };

  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))',
  }} footer={<DialogFooter actions={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveDraft}>{t('save')}</Button></Space>}><Button size="small" onClick={testDraft}>{t('test')}</Button></DialogFooter>} {...popupProps()}><div className={css.dialog}>
    <DialogSection title={t('sectionBasic')}><FieldGrid columns={1}>
      <Field label={t('label')} help={t('helpMetaName')}><Input size="small" value={draft.label} maxLength={40} onChange={value => set({ label: value })} /></Field>
    </FieldGrid></DialogSection>
    <DialogSection title={t('sectionSource')}>
      {draft.platform !== '' && currentPlatform === undefined ? <div className={css.missing}>{t('platformMissing')}</div> : null}
      <FieldGrid>
        <Field label={t('preset')} help={t('helpMetaPlatform')}>
          <Select size="small" value={draft.platform} onChange={value => set({ platform: value })} options={platformOptions} placeholder={t('choosePlatform')} />
        </Field>
        {link ? null : <Field label={t('valueMode')} help={t('helpParamType')}>
          <Select size="small" value={draft.valueMode} onChange={value => set({ valueMode: value })} options={[
            { value: 'expression', label: t('modeExpression') },
            { value: 'request', label: t('modeRequest') },
          ]} />
        </Field>}
        {link ? null : sourceFields()}
      </FieldGrid>
    </DialogSection>
    <DialogSection title={t('sectionValue')}>
      <FieldGrid>
        <Field label={t('dataKind')} help={t('helpDataKind')}>
          <Select size="small" value={kind} onChange={value => set({ format: { ...draft.format, kind: value }, display: { type: DISPLAY_BY_KIND[value][0], options: draft.display.options ?? {} } })} options={KIND_VALUES.map(value => ({ value, label: t(KIND_LABELS[value]) }))} />
        </Field>
        <Field label={t('displayType')} help={t('helpDisplayType')}>
          <Select size="small" value={draft.display.type} onChange={value => setDisplay({ type: value })} options={(DISPLAY_BY_KIND[kind] ?? ['text']).map(value => ({ value, label: t(DISPLAY_LABELS[value]) }))} />
        </Field>
        {link ? <Field label={t('linkUrl')} wide help={t('helpLinkUrl')}><Input size="small" value={draft.link?.url ?? ''} onChange={value => set({ link: { url: value } })} /></Field> : null}
        {kind === 'text' ? <Field label={t('textTemplate')} wide help={t('helpTextTemplate')}><Input size="small" value={draft.format?.template ?? ''} onChange={value => set({ format: { ...draft.format, template: value } })} placeholder="{value}°C" /></Field> : null}
        {link || draft.valueMode !== 'request' ? null : <>
          <Field label={t('valuePath')} wide help={t('helpValuePath')}><Input size="small" value={draft.extract?.value ?? ''} onChange={value => setExtract({ value })} placeholder="$.data.balance" /></Field>
          {kind !== 'boolean' && kind !== 'text' ? <Field label={t('limitPath')} wide help={t('helpLimitPath')}><Input size="small" value={draft.extract?.limit ?? ''} onChange={value => setExtract({ limit: value })} /></Field> : null}
          {kind !== 'boolean' && kind !== 'text' ? <Field label={t('derive')} help={t('helpDerive')}><Select size="small" value={derive} onChange={value => setExtract({ derive: value })} options={(kind === 'percent' ? ['ratio', 'remainingPercent'] : ['value', 'remaining', 'sum']).map(value => ({ value, label: value }))} /></Field> : null}
        </>}
      </FieldGrid>
    </DialogSection>
    <DialogSection title={t('sectionDisplay')}><FieldGrid>
      <Field label={t('decimals')} help={t('helpDecimals')}><InputNumber size="small" style={{ width: 96 }} min={0} max={4} value={draft.display.options?.decimals} onChange={value => setOptions({ decimals: value })} /></Field>
      {draft.display.type === 'bar' ? <Field label={t('barHeight')} help={t('helpBarHeight')}><InputNumber size="small" style={{ width: 96 }} min={2} max={12} value={draft.display.options?.height} onChange={value => setOptions({ height: value })} /></Field> : null}
      {draft.display.type === 'bar' || draft.display.type === 'badge' ? <Field label={t('thresholds')} wide help={t('helpThresholds')}><Input size="small" value={(draft.display.options?.thresholds ?? []).join(',')} onChange={value => setOptions({ thresholds: value.split(',').map(entry => Number(entry.trim())).filter(entry => Number.isFinite(entry)) })} /></Field> : null}
      {draft.display.type === 'bar' ? <Field label={t('showRemaining')} help={t('helpShowRemaining')}><Checkbox checked={draft.display.options?.showRemaining === true} onChange={checked => setOptions({ showRemaining: checked })} /></Field> : null}
      {draft.display.type === 'bar' ? <Field label={t('showReset')} help={t('helpShowReset')}><Checkbox checked={draft.display.options?.showReset === true} onChange={checked => setOptions({ showReset: checked })} /></Field> : null}
    </FieldGrid></DialogSection>
    {live ? null : <DialogSection title={t('sectionRefreshMeta')}><FieldGrid>
      <Field label={t('refreshInterval')} help={t('helpMetaRefresh')}><InputNumber size="small" style={{ width: 120 }} min={30} max={86400} step={30} value={draft.refresh?.intervalSec ?? 300} onChange={value => set({ refresh: { intervalSec: value } })} /></Field>
    </FieldGrid></DialogSection>}
    <DialogSection title={t('preview')}><div className={css.preview}><span className={kit.chip}><MetricValue metric={previewMetric(draft)} inline t={t} now={Date.now()} card={{}} /></span></div></DialogSection>
    {errorText === '' ? null : <Alert type="error" content={errorText} />}
    {testText === '' ? null : <Alert type={testResult.status === 'ok' ? 'success' : 'warning'} content={<div className={css.testresult}><div>{testText}</div></div>} />}
  </div></Modal>;
}
