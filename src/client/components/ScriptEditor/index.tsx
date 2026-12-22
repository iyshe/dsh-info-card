/** CodeMirror 6 editor for user JS function scripts. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { bracketMatching, indentOnInput, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { callContextAt, completionAt, hoverAt } from '../../app/script-ui.ts';
import css from './index.module.css';

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--dsw-alias-brand-primary)' },
  { tag: tags.string, color: 'var(--dsw-alias-state-success-primary)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--dsw-alias-state-warn-primary)' },
  { tag: tags.comment, color: 'var(--dsw-alias-label-tertiary)', fontStyle: 'italic' },
  { tag: [tags.propertyName, tags.function(tags.variableName)], color: 'var(--dsw-alias-state-business-primary)' },
  { tag: tags.variableName, color: 'var(--dsw-alias-label-primary)' },
  { tag: tags.invalid, color: 'var(--dsw-alias-state-error-primary)' },
]);

const editorTheme = EditorView.theme({
  '&': {
    color: 'var(--dsw-alias-label-primary)',
    backgroundColor: 'var(--dsw-alias-bg-layer-1)',
    fontSize: '13px',
  },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    lineHeight: '1.55',
    maxHeight: '280px',
    overflow: 'auto',
  },
  '.cm-content': {
    caretColor: 'var(--dsw-alias-label-primary)',
    padding: '7px 0',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--dsw-alias-bg-layer-1)',
    color: 'var(--dsw-alias-label-tertiary)',
    border: 'none',
    borderRight: '0.5px solid var(--dsw-alias-border-l2)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--dsw-alias-interactive-bg-hover)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--dsw-alias-interactive-bg-hover)' },
  '.cm-cursor': { borderLeftColor: 'var(--dsw-alias-label-primary)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 25%, transparent)',
  },
  '.cm-tooltip': {
    color: 'var(--dsw-alias-label-primary)',
    backgroundColor: 'var(--dsw-alias-bg-overlay)',
    border: '0.5px solid var(--dsw-alias-border-l2)',
    borderRadius: '8px',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--dsw-alias-interactive-bg-hover)',
  },
});

function completionFor(item) {
  const base = {
    label: item.label,
    detail: item.detail,
    info: item.info,
    type: item.kind,
  };
  if (item.kind === 'function') {
    return {
      ...base,
      apply: (view, _completion, from, to) => {
        const insert = `${item.label}()`;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + item.label.length + 1 },
          userEvent: 'input.complete',
        });
      },
    };
  }
  if (typeof item.apply === 'string') return { ...base, apply: item.apply };
  return base;
}

function signatureArgText(arg) {
  const optional = arg.required === false ? '?' : '';
  const rest = arg.rest === true ? '…' : '';
  const type = arg.type ? `: ${arg.type}` : '';
  return `${rest}${arg.name}${optional}${type}`;
}

export function ScriptEditor({
  value = '',
  onChange,
  model,
  label = '',
  ariaLabel = undefined,
  placeholder = '',
  readOnly = false,
  id = undefined,
  t = key => key,
  onFormat = undefined,
}) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const modelRef = useRef(model);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const syncing = useRef(false);
  const [signature, setSignature] = useState(null);
  const [formatting, setFormatting] = useState(false);
  const [formatError, setFormatError] = useState('');
  modelRef.current = model;
  valueRef.current = value;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (hostRef.current === null) return undefined;
    const completionSource = context => {
      const currentModel = modelRef.current;
      const result = completionAt(context.state.doc.toString(), context.pos, currentModel);
      if (result === null) return null;
      return { from: result.from, options: result.items.map(completionFor) };
    };
    const hoverSource = (view, pos) => {
      const doc = hoverAt(view.state.doc.toString(), pos, modelRef.current);
      if (doc === undefined) return null;
      return {
        pos: doc.from,
        end: doc.to,
        create() {
          const dom = document.createElement('div');
          dom.className = css.hover;
          const title = document.createElement('div');
          title.className = css.hoverTitle;
          title.textContent = doc.title;
          dom.appendChild(title);
          if (doc.signature) {
            const sig = document.createElement('div');
            sig.className = css.hoverSignature;
            sig.textContent = doc.signature;
            dom.appendChild(sig);
          }
          if (doc.docs) {
            const body = document.createElement('div');
            body.className = css.hoverDocs;
            body.textContent = doc.docs;
            dom.appendChild(body);
          }
          return { dom };
        },
      };
    };
    const extensions = [
      lineNumbers(),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      dropCursor(),
      highlightActiveLine(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      javascript(),
      javascriptLanguage.data.of({ autocomplete: completionSource }),
      syntaxHighlighting(highlight),
      editorTheme,
      EditorView.lineWrapping,
      autocompletion(),
      hoverTooltip(hoverSource),
      EditorView.contentAttributes.of({
        'aria-label': ariaLabel ?? label,
        spellcheck: 'false',
        ...(id === undefined ? {} : { id }),
      }),
      EditorView.editable.of(!readOnly),
      EditorState.readOnly.of(readOnly),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          const text = update.state.doc.toString();
          if (!syncing.current) {
            valueRef.current = text;
            onChangeRef.current?.(text);
          }
        }
        if (update.docChanged || update.selectionSet) {
          const head = update.state.selection.main.head;
          const next = callContextAt(update.state.doc.toString(), head, modelRef.current) ?? null;
          setSignature(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        }
      }),
      keymap.of([...defaultKeymap, ...historyKeymap, ...closeBracketsKeymap, ...completionKeymap]),
    ];
    if (typeof placeholder === 'string' && placeholder !== '') extensions.push(cmPlaceholder(placeholder));
    const view = new EditorView({
      state: EditorState.create({ doc: valueRef.current ?? '', extensions }),
      parent: hostRef.current,
    });
    viewRef.current = view;
    const initialHead = view.state.selection.main.head;
    setSignature(callContextAt(view.state.doc.toString(), initialHead, modelRef.current) ?? null);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [readOnly, ariaLabel, id, label, placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    const next = value ?? '';
    if (view.state.doc.toString() === next) return;
    syncing.current = true;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
    syncing.current = false;
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    const head = view.state.selection.main.head;
    const next = callContextAt(view.state.doc.toString(), head, modelRef.current) ?? null;
    setSignature(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }, [model]);

  const runFormat = async () => {
    if (typeof onFormat !== 'function' || readOnly) return;
    const view = viewRef.current;
    const current = view?.state.doc.toString() ?? valueRef.current ?? '';
    if (current.trim() === '') return;
    setFormatting(true);
    setFormatError('');
    try {
      const formatted = await onFormat(current);
      if (typeof formatted !== 'string') throw new Error('format failed');
      const target = viewRef.current;
      if (target !== null && formatted !== current) {
        target.dispatch({ changes: { from: 0, to: target.state.doc.length, insert: formatted } });
      }
    } catch (error) {
      setFormatError(error?.message ?? '');
    } finally {
      setFormatting(false);
    }
  };

  const activeIndex = signature?.args?.length
    ? Math.min(Math.max(signature.activeIndex ?? 0, 0), signature.args.length - 1)
    : -1;
  const showFormat = typeof onFormat === 'function' && !readOnly;
  return <div className={css.wrap}>
    {showFormat ? <div className={css.toolbar}>
      <button type="button" className={css.formatButton} onClick={() => { void runFormat(); }} disabled={formatting} title={t('formatScript')} aria-label={t('formatScript')}>
        {formatting ? t('formatting') : t('formatScript')}
      </button>
    </div> : null}
    {formatError === '' ? null : <div className={css.formatError} role="alert">{`${t('formatFailed')}: ${formatError}`}</div>}
    <div ref={hostRef} className={css.editor} data-script-editor="" />
    {signature === null ? null : <div className={css.signature} aria-live="polite">
      <span className={css.signatureName}>{signature.name}</span>
      <span>{'('}</span>
      {(signature.args ?? []).map((arg, index) => <React.Fragment key={`${arg.name}-${index}`}>
        {index === 0 ? null : ', '}
        <span className={css.signatureArg} data-active={index === activeIndex ? 'true' : undefined}>{signatureArgText(arg)}</span>
      </React.Fragment>)}
      <span>{')'}</span>
      {signature.output ? <span className={css.signatureOutput}>{` → ${signature.output}`}</span> : null}
    </div>}
  </div>;
}
