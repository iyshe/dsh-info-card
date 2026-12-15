/** Expression editor: `$` completion, function insertion, parameter hints and type badge. */
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { applyCompletion, callContextAt, completionAt, expressionType } from '../../app/expression-ui.ts';
import { Input } from '../../ui/arco.tsx';
import css from './index.module.css';

export function ExpressionInput({
  value,
  onChange,
  functions = [],
  platforms = [],
  t = key => key,
  placeholder = undefined,
  ariaLabel = undefined,
  id = undefined,
}) {
  const ref = useRef(null);
  const pendingCaret = useRef(null);
  const [caret, setCaret] = useState(0);
  const [completion, setCompletion] = useState(null);
  const [selected, setSelected] = useState(0);
  const model = { functions, platforms };
  const area = () => ref.current?.dom ?? ref.current;

  useEffect(() => {
    if (pendingCaret.current !== null && area() !== null && area() !== undefined) {
      const next = Math.max(0, Math.min(value.length, pendingCaret.current));
      area()?.setSelectionRange?.(next, next);
      setCaret(next);
      pendingCaret.current = null;
    }
  }, [value]);

  const change = (next, nextCaret) => {
    setCaret(nextCaret);
    onChange(next);
    const context = completionAt(next, nextCaret, model);
    const visible = context !== null && (context.items.length > 0 || context.env === true);
    setCompletion(visible ? { ...context, caret: nextCaret } : null);
    setSelected(0);
  };

  const choose = item => {
    if (completion === null) return;
    const result = applyCompletion(value, completion.caret, completion, item);
    pendingCaret.current = result.caret;
    if (item.kind === 'platform' || item.kind === 'env') {
      const context = completionAt(result.value, result.caret, model);
      setCompletion(context !== null && (context.items.length > 0 || context.env === true)
        ? { ...context, caret: result.caret }
        : null);
    } else {
      setCompletion(null);
    }
    setSelected(0);
    onChange(result.value);
    setCaret(result.caret);
  };

  const onKeyDown = event => {
    if (completion !== null) {
      const count = completion.items.length;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (count > 0) setSelected(index => (index + 1) % count);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (count > 0) setSelected(index => (index - 1 + count) % count);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (count > 0) {
          event.preventDefault();
          choose(completion.items[selected] ?? completion.items[0]);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setCompletion(null);
        return;
      }
    }
    if (event.key === 'Escape') setCompletion(null);
  };

  const analysis = value.trim() === '' ? null : expressionType(value, model);
  const call = callContextAt(value, caret, functions);
  const label = ariaLabel ?? t('expressionLabel');

  return <div className={css.wrap}>
    <Input.TextArea
      id={id}
      ref={ref}
      className={css.input}
      rows={2}
      spellCheck={false}
      aria-label={label}
      placeholder={placeholder ?? t('expressionPlaceholder')}
      value={value}
      onChange={(next, event) => change(next, event?.target?.selectionStart ?? next.length)}
      onClick={event => setCaret(event?.currentTarget?.selectionStart ?? 0)}
      onKeyUp={event => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) setCaret(event.currentTarget.selectionStart ?? 0);
      }}
      onKeyDown={onKeyDown}
      onBlur={() => setCompletion(null)}
    />
    {completion !== null ? <div className={css.popup} role="listbox" aria-label={t('expressionSuggestions')}>
      {completion.items.map((item, index) => <button
        key={`${item.kind}-${item.id ?? item.key ?? index}`}
        type="button"
        role="option"
        aria-selected={index === selected}
        className={index === selected ? `${css.item} ${css.itemActive}` : css.item}
        onMouseDown={event => {
          event.preventDefault();
          choose(item);
        }}
      >
        <span className={css.itemLabel}>{item.kind === 'function' ? `$` : ''}{item.label ?? item.id}</span>
        <span className={css.itemDetail}>{item.detail ?? ''}</span>
      </button>)}
      {completion.items.length === 0 ? <div className={css.empty}>{t('expressionEnvHint')}</div> : null}
    </div> : null}
    {call !== undefined ? <div className={css.paramBar}>
      <span className={css.paramTitle}>{`$ ${call.fn} · ${t('expressionInputs')}`}</span>
      {call.spec === undefined
        ? <span className={css.paramMissing}>{t('expressionUnknownFunction')}</span>
        : (call.spec.inputs ?? []).map((input, index) => <span
          key={input.name}
          className={css.paramChip}
          data-active={index === call.argIndex ? 'true' : undefined}
          data-rest={input.rest === true ? 'true' : undefined}
        >{`${input.name}${input.rest === true ? '…' : ''}: ${input.type}${input.required === true ? ' *' : ''}`}</span>)}
    </div> : null}
    <div className={css.footer}>
      {analysis === null ? null : analysis.ok
        ? <span className={css.output}>{`→ ${analysis.label}`}</span>
        : <span className={css.error}>{analysis.error.message}</span>}
    </div>
  </div>;
}
