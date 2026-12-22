/** Metadata editor dialog: a JS value script, display form and optional color script. */
import * as React from 'react';
import { useRef, useState } from 'react';
import { Alert, Button, Input, InputNumber, Modal, Select, Space } from '../../ui/arco.tsx';
import { popupProps } from '../../ui/arco.tsx';
import { DIALOG_CLASS, DialogFooter, DialogSection, Field, FieldGrid } from '../DialogSection/index.tsx';
import { MetricValue } from '../Metric/index.tsx';
import { ScriptEditor } from '../ScriptEditor/index.tsx';
import { localized } from '../../app/platform.ts';
import { buildScriptModel } from '../../app/script-ui.ts';
import { DEFAULT_COLOR_SCRIPT, DEFAULT_VALUE_SCRIPT, NODE_COLOR_SCRIPT, NODE_VALUE_SCRIPT } from '../../app/script-defaults.ts';
import { DEFAULT_GAUGE_SIZE, GAUGE_SIZES, gaugeSizeOf } from '../../app/format.ts';
import css from './index.module.css';
import kit from '../CardKit/kit.module.css';

const DISPLAY_LABELS = { text: 'displayText', badge: 'displayBadge', bar: 'displayBar', gauge: 'displayGauge', switch: 'displaySwitch' };
const DISPLAY_TYPES = ['text', 'badge', 'bar', 'gauge', 'switch'];

function blankDef() {
  return {
    id: `m${Date.now().toString(36).slice(-6)}`,
    label: '',
    platform: '',
    display: { type: 'text' },
    script: DEFAULT_VALUE_SCRIPT,
    colorScript: DEFAULT_COLOR_SCRIPT,
    refresh: { intervalSec: 300 },
  };
}

function draftOf(def) {
  const base = blankDef();
  if (def === undefined || def === null) return base;
  const type = DISPLAY_TYPES.includes(def.display?.type) ? def.display.type : 'text';
  return {
    ...base,
    id: def.id,
    label: def.label,
    platform: def.platform ?? '',
    display: type === 'gauge' ? { type, size: gaugeSizeOf(def.display) } : { type },
    script: typeof def.script === 'string' && def.script.trim() !== '' ? def.script : DEFAULT_VALUE_SCRIPT,
    colorScript: typeof def.colorScript === 'string' && def.colorScript.trim() !== '' ? def.colorScript : DEFAULT_COLOR_SCRIPT,
    refresh: { ...(def.refresh ?? { intervalSec: 300 }) },
  };
}

export function MetaModal({
  ctx,
  state,
  store,
  t,
  active,
  definitions,
  def,
  onClose,
  onSaved,
  onError,
  error,
}) {
  const editing = def !== undefined && def !== null;
  const builtin = def?.locked === true;
  const [draft, setDraft] = useState(() => draftOf(def));
  const initial = useRef(JSON.stringify(draft));
  const [testResult, setTestResult] = useState(null);
  const dirty = () => JSON.stringify(draft) !== initial.current;
  const set = patch => setDraft({ ...draft, ...patch });

  const platforms = definitions?.platforms ?? [];
  const currentPlatform = platforms.find(platform => platform.id === draft.platform);
  const model = buildScriptModel({ definitions, platformId: draft.platform });
  const formatScript = async source => {
    const result = await store.call('script/format', { source });
    return result.source;
  };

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

  const payloadOf = base => {
    const colorScript = String(base.colorScript ?? '').trim();
    const gauge = base.display.type === 'gauge';
    const display = gauge ? { type: 'gauge', size: gaugeSizeOf(base.display) } : { type: base.display.type };
    if (builtin) return {
      id: base.id,
      colorScript,
      ...(gauge ? { display: { size: display.size } } : {}),
    };
    return {
      id: base.id,
      label: base.label,
      platform: base.platform,
      display,
      script: String(base.script ?? '').trim(),
      ...(colorScript === '' ? {} : { colorScript }),
      refresh: base.refresh ?? { intervalSec: 300 },
    };
  };

  const saveDraft = async () => {
    onError(null);
    const payload = payloadOf(draft);
    try {
      await store.call(editing ? 'update' : 'define', editing ? { id: payload.id, def: payload } : { def: payload });
      await store.loadDefinitions();
      await store.refreshMetrics?.([payload.id]);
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
    try {
      const result = await store.call('test', { def: payload, locale: store.locale?.() ?? 'en' });
      setTestResult(result);
    } catch (failure) {
      onError(failure);
    }
  };

  const platformOptions = platforms.map(platform => ({ value: platform.id, label: localized(platform.label, active) || platform.id }));
  const errorText = error ? `${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`.trim() : '';
  const firstResult = testResult?.values?.[0];
  const testDisplayType = firstResult?.display ?? draft.display.type;
  const testMetric = testResult ? {
    id: draft.id,
    label: draft.label,
    platform: draft.platform,
    status: testResult.status,
    display: testDisplayType === 'gauge'
      ? { type: 'gauge', size: firstResult?.size ?? gaugeSizeOf(draft.display) }
      : { type: testDisplayType },
    value: firstResult?.value ?? undefined,
    color: firstResult?.color ?? undefined,
    error: testResult.error ?? undefined,
    reason: testResult.error?.code,
  } : null;
  const testText = testResult
    ? `${t('testResult')}: ${testResult.status}${firstResult === undefined ? '' : ` · ${firstResult.value ?? ''}${firstResult.color ? ` · ${firstResult.color}` : ''}`}`
    : '';
  const title = editing ? t('metaEditTitle') : t('metaCreateTitle');
  const live = def?.live !== undefined;

  return <Modal visible title={draft.label.trim() === '' ? title : `${title} · ${draft.label.trim()}`} className={DIALOG_CLASS} onCancel={requestClose} maskClosable={false} alignCenter style={{
    width: 'min(760px, calc(100vw - 48px))',
  }} footer={<DialogFooter actions={<Space size={8}><Button size="small" onClick={requestClose}>{t('cancel')}</Button><Button size="small" type="primary" onClick={saveDraft}>{t('save')}</Button></Space>}><Button size="small" onClick={testDraft}>{t('test')}</Button></DialogFooter>} {...popupProps()}><div className={css.dialog}>
    <DialogSection title={t('sectionBasic')} hint={builtin ? t(draft.display.type === 'gauge' ? 'builtinGaugeHint' : 'builtinColorOnlyHint') : undefined}><FieldGrid columns={1}>
      <Field label={t('label')} help={t('helpMetaName')}><Input size="small" value={draft.label} maxLength={40} disabled={builtin} onChange={value => set({ label: value })} /></Field>
    </FieldGrid></DialogSection>
    <DialogSection title={t('sectionSource')}>
      {draft.platform !== '' && currentPlatform === undefined ? <div className={css.missing}>{t('platformMissing')}</div> : null}
      <FieldGrid>
        <Field label={t('preset')} help={t('helpMetaPlatform')}>
          <Select size="small" value={draft.platform} disabled={builtin} onChange={value => set({ platform: value })} options={platformOptions} placeholder={t('choosePlatform')} />
        </Field>
        <Field label={t('scriptLabel')} wide help={t('helpScriptLabel')}>
          <div className={css.fieldstack}>
            <ScriptEditor value={draft.script} onChange={value => set({ script: value })} model={model} label={t('scriptLabel')} placeholder="async function (ctx) { ... }" readOnly={builtin} t={t} onFormat={formatScript} />
            {!builtin ? <div className={css.fieldnote}><Button size="small" type="secondary" onClick={() => set({ script: NODE_VALUE_SCRIPT })}>{t('useNodeValueExample')}</Button></div> : null}
          </div>
        </Field>
      </FieldGrid>
    </DialogSection>
    <DialogSection title={t('sectionValue')}>
      <FieldGrid>
        <Field label={t('displayType')} help={t('helpDisplayType')}>
          <Select size="small" value={draft.display.type} disabled={builtin} onChange={value => set({ display: value === 'gauge' ? { type: value, size: DEFAULT_GAUGE_SIZE } : { type: value } })} options={DISPLAY_TYPES.map(value => ({ value, label: t(DISPLAY_LABELS[value]) }))} />
        </Field>
        {draft.display.type === 'gauge' ? <Field label={t('gaugeSize')} help={t('helpGaugeSize')}>
          <Select size="small" value={gaugeSizeOf(draft.display)} onChange={value => set({ display: { type: 'gauge', size: value } })} options={GAUGE_SIZES.map(value => ({ value, label: value }))} />
        </Field> : null}
        <Field label={t('colorScriptLabel')} wide help={t('helpColorScriptLabel')}>
          <div className={css.fieldstack}>
            <ScriptEditor value={draft.colorScript} onChange={value => set({ colorScript: value })} model={model} label={t('colorScriptLabel')} placeholder="async function (value, ctx) { return &quot;success&quot; }" t={t} onFormat={formatScript} />
            <div className={css.fieldnote}><Button size="small" type="secondary" onClick={() => set({ colorScript: NODE_COLOR_SCRIPT })}>{t('useNodeColorExample')}</Button></div>
          </div>
        </Field>
      </FieldGrid>
    </DialogSection>
    {live ? null : <DialogSection title={t('sectionRefreshMeta')}><FieldGrid>
      <Field label={t('refreshInterval')} help={t('helpMetaRefresh')}><InputNumber size="small" style={{ width: 120 }} min={5} max={86400} step={5} value={draft.refresh?.intervalSec ?? 300} disabled={builtin} onChange={value => set({ refresh: { intervalSec: value } })} /></Field>
    </FieldGrid></DialogSection>}
    <DialogSection title={t('preview')}><div className={css.preview}>{testMetric === null ? <span className={kit.hint}>{t('previewHint')}</span> : <span className={kit.chip}><MetricValue metric={testMetric} inline t={t} now={Date.now()} /></span>}</div></DialogSection>
    {errorText === '' ? null : <Alert type="error" content={errorText} />}
    {testText === '' ? null : <Alert type={testResult.status === 'ok' ? 'success' : 'warning'} content={<div className={css.testresult}><div>{testText}</div></div>} />}
  </div></Modal>;
}
