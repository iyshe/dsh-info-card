/** Shared primitive controls. */
import * as React from 'react';
import { useState, useEffect } from 'react';
import { HEX_COLOR } from '../components/style.ts';
export function field(label, control) {
  return [<label key={`l-${label}`}>{label}</label>, <span key={`c-${label}`}>{control}</span>];
}
export function TextInput(props) {
  return <input className="dsh-ip-input" type="text" {...props} />;
}
export function ColorField({
  value,
  onChange,
  label
}) {
  const [text, setText] = useState(value ?? '');
  const valid = HEX_COLOR.test(text);
  useEffect(() => {
    setText(value ?? '');
  }, [value]);
  const commit = next => {
    setText(next);
    if (next === '' || HEX_COLOR.test(next)) onChange(next);
  };
  const current = /^#[0-9a-fA-F]{6}$/.test(text) ? text : '#888888';
  return <span className="dsh-ip-inline" style={{
    gap: 6
  }}><input type="color" value={current} aria-label={label} onChange={event => commit(event.target.value)} /><input className="dsh-ip-input" style={valid || text === '' ? {
      width: 110
    } : {
      width: 110,
      borderColor: 'var(--dsw-alias-state-error-primary)'
    }} value={text} placeholder="#rrggbb" aria-label={label} aria-invalid={valid || text === '' ? 'false' : 'true'} onChange={event => commit(event.target.value.trim())} /><button type="button" className="dsh-ip-btn" onClick={() => {
      setText('');
      onChange('');
    }}>×</button></span>;
}
export function Select({
  value,
  onChange,
  options
}) {
  return <select className="dsh-ip-select" value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
}
