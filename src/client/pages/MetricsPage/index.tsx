/** Metrics library page: list, draft editor, test and delete. */
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MetricValue } from '../../components/Metric/index.tsx';
import { CredentialField } from '../../components/CredentialField/index.tsx';
import { field, Select, TextInput } from '../../ui/controls.tsx';
import { previewMetric } from '../../ui/preview.ts';
export function MetricsPage({
  ctx,
  store,
  definitions,
  state,
  active,
  t,
  intent,
  onIntentHandled,
  error,
  onError
}) {
  const [draft, setDraft] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const defs = definitions.defs ?? [];
  const layout = state.layout;
  const snapshot = state.snapshot;
  const metrics = snapshot?.metrics ?? [];
  const statusOf = id => metrics.find(metric => metric.id === id)?.status ?? 'idle';
  const cardsWithMetric = id => (layout?.cards ?? []).filter(card => card.metrics.includes(id)).length;
  const startCreate = () => {
    setDraft({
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
    });
    setTestResult(null);
    onError(null);
  };
  const startEdit = def => {
    setDraft(JSON.parse(JSON.stringify(def)));
    setTestResult(null);
    onError(null);
  };
  const saveDraft = async () => {
    onError(null);
    try {
      const exists = defs.some(def => def.id === draft.id);
      await store.call(exists ? 'update' : 'define', exists ? {
        id: draft.id,
        def: draft
      } : {
        def: draft
      });
      await store.loadDefinitions();
      await store.loadSnapshot('snapshot');
      setDraft(null);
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
  const removeDef = async id => {
    try {
      await store.call('delete', {
        id
      });
      await store.loadDefinitions();
      await store.loadSnapshot('snapshot');
      setConfirmDelete(null);
    } catch (failure) {
      onError(failure);
    }
  };
  useEffect(() => {
    if (intent?.tab === 'metrics' && intent.action === 'create') {
      startCreate();
      onIntentHandled();
    }
  }, [intent]);
  const kindOptions = ['currency', 'percent', 'tokens', 'credits', 'count', 'boolean', 'text', 'link'].map(value => ({
    value,
    label: value
  }));
  const displayOptionsFor = kind => {
    const map = {
      currency: ['text', 'badge', 'link'],
      percent: ['text', 'bar', 'badge'],
      tokens: ['text', 'badge', 'link'],
      credits: ['text', 'badge', 'link'],
      count: ['text', 'badge', 'link'],
      boolean: ['badge', 'switch'],
      text: ['text', 'badge'],
      link: ['link']
    };
    return (map[kind] ?? ['text']).map(value => ({
      value,
      label: value
    }));
  };
  const presetOptions = definitions.presets.map(preset => ({
    value: preset.id,
    label: preset.label[active.startsWith('zh') ? 'zh' : 'en'] ?? preset.id
  }));
  const currentPreset = definitions.presets.find(preset => preset.id === draft?.preset);
  const interfaceOptions = (currentPreset?.interfaces ?? []).map(entry => ({
    value: entry.id,
    label: entry.label[active.startsWith('zh') ? 'zh' : 'en'] ?? entry.id
  }));
  const renderDraftForm = () => {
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
    const custom = draft.preset === 'custom';
    return <div className="dsh-ip-form">{field(t('label'), <TextInput value={draft.label} onChange={event => set({
        label: event.target.value
      })} />)}{field(t('preset'), <Select value={draft.preset} onChange={value => set({
        preset: value,
        interface: undefined
      })} options={presetOptions} />)}{custom ? null : field(t('interfaceName'), <Select value={draft.interface ?? ''} onChange={value => set({
        interface: value
      })} options={interfaceOptions} />)}{custom ? field(t('url'), <TextInput value={draft.request?.url ?? ''} onChange={event => set({
        request: {
          ...(draft.request ?? {}),
          url: event.target.value
        }
      })} />) : null}{custom ? field(t('method'), <Select value={draft.request?.method ?? 'GET'} onChange={value => set({
        request: {
          ...(draft.request ?? {}),
          method: value
        }
      })} options={[{
        value: 'GET',
        label: 'GET'
      }, {
        value: 'POST',
        label: 'POST'
      }]} />) : null}{custom ? field(t('authType'), <Select value={draft.request?.auth?.type ?? 'none'} onChange={value => set({
        request: {
          ...(draft.request ?? {}),
          auth: {
            ...(draft.request?.auth ?? {}),
            type: value
          }
        }
      })} options={['none', 'bearer', 'header', 'basic', 'query'].map(value => ({
        value,
        label: value
      }))} />) : null}{custom && (draft.request?.auth?.type ?? 'none') !== 'none' ? field(t('authRef'), <TextInput value={draft.request?.auth?.ref ?? ''} onChange={event => set({
        request: {
          ...(draft.request ?? {}),
          auth: {
            ...(draft.request?.auth ?? {}),
            ref: event.target.value
          }
        }
      })} />) : null}{custom && ['header', 'query'].includes(draft.request?.auth?.type) ? field(t('headerName'), <TextInput value={draft.request?.auth?.name ?? ''} onChange={event => set({
        request: {
          ...(draft.request ?? {}),
          auth: {
            ...(draft.request?.auth ?? {}),
            name: event.target.value
          }
        }
      })} />) : null}{custom && (draft.request?.auth?.type ?? 'none') !== 'none' ? <div key="credential" style={{
        gridColumn: '1 / -1'
      }}><CredentialField ctx={ctx} refName={draft.request?.auth?.ref} t={t} /></div> : null}{field(t('dataKind'), <Select value={draft.format.kind} onChange={value => set({
        format: {
          ...draft.format,
          kind: value
        },
        display: {
          type: displayOptionsFor(value)[0].value,
          options: draft.display.options ?? {}
        }
      })} options={kindOptions} />)}{field(t('displayType'), <Select value={draft.display.type} onChange={value => setDisplay({
        type: value
      })} options={displayOptionsFor(draft.format.kind)} />)}{draft.format.kind === 'link' ? field(t('linkUrl'), <TextInput value={draft.link?.url ?? ''} onChange={event => set({
        link: {
          url: event.target.value
        }
      })} />) : null}{draft.format.kind === 'link' ? null : field(t('valuePath'), <TextInput value={draft.extract?.value ?? ''} onChange={event => setExtract({
        value: event.target.value
      })} />)}{draft.format.kind === 'percent' && draft.extract?.derive !== 'remainingPercent' ? field(t('limitPath'), <TextInput value={draft.extract?.limit ?? ''} onChange={event => setExtract({
        limit: event.target.value
      })} />) : draft.format.kind === 'percent' ? field(t('limitPath'), <TextInput value={draft.extract?.limit ?? ''} onChange={event => setExtract({
        limit: event.target.value
      })} />) : null}{draft.format.kind === 'percent' || draft.format.kind === 'boolean' || draft.format.kind === 'text' || draft.format.kind === 'link' ? null : field(t('limitPath'), <TextInput value={draft.extract?.limit ?? ''} onChange={event => setExtract({
        limit: event.target.value
      })} />)}{draft.format.kind === 'link' ? null : field(t('derive'), <Select value={draft.extract?.derive ?? 'value'} onChange={value => setExtract({
        derive: value
      })} options={(draft.format.kind === 'percent' ? ['ratio', 'remainingPercent'] : ['value', 'remaining', 'sum']).map(value => ({
        value,
        label: value
      }))} />)}{field(t('decimals'), <TextInput value={String(draft.display.options?.decimals ?? '')} onChange={event => setOptions({
        decimals: Number(event.target.value)
      })} />)}{draft.display.type === 'bar' ? field(t('barHeight'), <TextInput value={String(draft.display.options?.height ?? '')} onChange={event => setOptions({
        height: Number(event.target.value)
      })} />) : null}{draft.display.type === 'bar' || draft.display.type === 'badge' ? field(t('thresholds'), <TextInput value={(draft.display.options?.thresholds ?? []).join(',')} onChange={event => setOptions({
        thresholds: event.target.value.split(',').map(value => Number(value.trim())).filter(value => Number.isFinite(value))
      })} />) : null}{draft.display.type === 'bar' ? field(t('showRemaining'), <input type="checkbox" checked={draft.display.options?.showRemaining === true} onChange={event => setOptions({
        showRemaining: event.target.checked
      })} />) : null}{draft.display.type === 'bar' ? field(t('showReset'), <input type="checkbox" checked={draft.display.options?.showReset === true} onChange={event => setOptions({
        showReset: event.target.checked
      })} />) : null}{draft.display.type === 'switch' ? field(t('onLabel'), <TextInput value={draft.display.options?.onLabel ?? ''} onChange={event => setOptions({
        onLabel: event.target.value
      })} />) : null}{draft.display.type === 'switch' ? field(t('offLabel'), <TextInput value={draft.display.options?.offLabel ?? ''} onChange={event => setOptions({
        offLabel: event.target.value
      })} />) : null}<div className="dsh-ip-inline" style={{
        gridColumn: '1 / -1',
        gap: 8,
        alignItems: 'center'
      }}><span className="dsh-ip-hint">{t('preview')}</span><span className="dsh-ip-card" data-pill="true" style={{
          cursor: 'default',
          pointerEvents: 'none'
        }}><MetricValue metric={previewMetric(draft)} inline t={t} now={Date.now()} card={{}} /></span></div>{error ? <div className="dsh-ip-error">{`${error.code ?? ''} ${error.field ?? ''} ${error.message ?? ''}`}</div> : null}{testResult ? <div className="dsh-ip-hint">{`${t('testResult')}: ${testResult.status}`}{testResult.values?.length ? ` · ${testResult.values.map(value => value.text).join(' / ')}` : ''}{testResult.shape ? <pre className="dsh-ip-hint" style={{
          margin: 0,
          whiteSpace: 'pre-wrap'
        }}>{JSON.stringify(testResult.shape)}</pre> : null}</div> : null}<div className="dsh-ip-inline" style={{
        gridColumn: '1 / -1',
        justifyContent: 'flex-end'
      }}><button type="button" className="dsh-ip-btn" onClick={testDraft}>{t('test')}</button><button type="button" className="dsh-ip-btn" onClick={saveDraft}>{t('save')}</button><button type="button" className="dsh-ip-btn" onClick={() => setDraft(null)}>{t('cancel')}</button></div></div>;
  };
  const statusChip = status => <span className="dsh-ip-chip" data-status={status === 'ok' ? 'ok' : status === 'unconfigured' ? 'warn' : status === 'error' ? 'error' : 'idle'}>{status}</span>;
  return <section className="dsh-ip-panel"><div className="dsh-ip-panelhead"><div><h3 className="dsh-ip-panel-title">{t('mainTab')}</h3><div className="dsh-ip-hint">{`${defs.length} ${t('metricCount')}`}</div></div><button type="button" className="dsh-ip-btn" onClick={startCreate}>{`+ ${t('newMetric')}`}</button></div>{defs.length === 0 ? <div className="dsh-ip-hint">{t('noMetrics')}</div> : null}<div className="dsh-ip-list">{defs.map(def => <React.Fragment key={def.id}><div className="dsh-ip-listrow"><div className="dsh-ip-listmain"><span className="dsh-ip-strong">{def.label}</span><span className="dsh-ip-hint">{`${def.preset}${def.interface ? ` · ${def.interface}` : ''}`}</span></div>{statusChip(statusOf(def.id))}<span className="dsh-ip-hint">{`${cardsWithMetric(def.id)} ${t('cardsTab')}`}</span><div className="dsh-ip-listactions"><button type="button" className="dsh-ip-btn" onClick={() => startEdit(def)}>{t('modeEdit')}</button><button type="button" className="dsh-ip-btn" onClick={() => setConfirmDelete(def.id)}>{t('remove')}</button></div></div>{confirmDelete === def.id ? <div className="dsh-ip-confirm"><span>{`${t('deleteConfirm')} ${t('affectedCards')}: ${cardsWithMetric(def.id)}`}</span><button type="button" className="dsh-ip-btn" onClick={() => removeDef(def.id)}>{t('remove')}</button><button type="button" className="dsh-ip-btn" onClick={() => setConfirmDelete(null)}>{t('cancel')}</button></div> : null}</React.Fragment>)}</div>{draft !== null ? <div className="dsh-ip-editor"><div className="dsh-ip-panelhead"><h3 className="dsh-ip-panel-title">{defs.some(entry => entry.id === draft.id) ? t('modeEdit') : t('modeCreate')}</h3><span className="dsh-ip-hint">{draft.preset}</span></div>{renderDraftForm()}</div> : null}</section>;
}
