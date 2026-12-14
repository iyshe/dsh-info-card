/** Free-text/metadata combobox for a built-in text field: type a literal or pick a reference. */
import * as React from 'react';
import { useState } from 'react';
import { AutoComplete, Input, popupProps } from '../../ui/arco.tsx';
import { metadataSourceOf } from '../../app/platform.ts';
import { isReference } from '../../app/references.ts';
import css from './index.module.css';

function optionsOf(list, platforms, active) {
  return list.map(entry => (
    <AutoComplete.Option key={entry.id} value={entry.id} data-source={metadataSourceOf(entry, platforms, active)}>
      {entry.label}
    </AutoComplete.Option>
  ));
}

export function ReferenceInput({
  value,
  onChange,
  donors = [],
  allDefs = [],
  platforms = [],
  active = 'en',
  t,
  disabled = false
}) {
  const [typing, setTyping] = useState(false);
  const referenced = isReference(value);
  const refId = referenced ? value.ref : undefined;
  const donor = refId === undefined ? undefined : (allDefs ?? []).find(entry => entry.id === refId);
  const display = referenced ? (donor?.label ?? refId ?? '') : (typeof value === 'string' ? value : '');
  const builtin = (donors ?? []).filter(entry => entry.locked === true);
  const user = (donors ?? []).filter(entry => entry.locked !== true);
  const filterOption = (input, option) => {
    if (!typing) return true;
    const query = String(input ?? '').trim().toLowerCase();
    if (query === '') return true;
    const props = option?.props ?? {};
    const label = String(props.children ?? '').toLowerCase();
    const source = String(props['data-source'] ?? '').toLowerCase();
    return label.includes(query) || source.includes(query);
  };
  return (
    <AutoComplete
      className={css.combo}
      value={display}
      placeholder={t('referencePlaceholder')}
      allowClear
      disabled={disabled}
      triggerElement={<Input size="small" />}
      inputProps={{
        // A reference shows its donor label; selecting it on focus lets the
        // first keystroke replace the label with a literal instead of appending.
        onFocus: event => {
          if (referenced) event.target.select?.();
        }
      }}
      onFocus={() => setTyping(false)}
      onBlur={() => setTyping(false)}
      onChange={(next, option) => {
        // A selection also reports through onChange with the option attached;
        // onSelect owns that path so a reference never flashes as a literal id.
        if (option !== undefined) return;
        setTyping(true);
        onChange(next);
      }}
      onSelect={id => {
        setTyping(false);
        onChange({ ref: id });
      }}
      filterOption={filterOption}
      {...popupProps()}
    >
      {builtin.length === 0 ? null : (
        <AutoComplete.OptGroup label={t('builtinGroup')}>
          {optionsOf(builtin, platforms, active)}
        </AutoComplete.OptGroup>
      )}
      {user.length === 0 ? null : (
        <AutoComplete.OptGroup label={t('mineGroup')}>
          {optionsOf(user, platforms, active)}
        </AutoComplete.OptGroup>
      )}
    </AutoComplete>
  );
}
