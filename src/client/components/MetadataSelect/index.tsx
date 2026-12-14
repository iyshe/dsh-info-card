/** Searchable metadata picker shared by the card editor's cells and the reference control. */
import * as React from 'react';
import { Select } from '../../ui/arco.tsx';
import { metadataSourceOf } from '../../app/platform.ts';
import css from './index.module.css';

export function MetadataSelect({
  defs = [],
  platforms = [],
  active = 'en',
  value,
  onChange,
  t,
  placeholder,
  excludeIds = undefined,
  disabled = false,
  size = 'small' as 'mini' | 'small' | 'default' | 'large',
  style = undefined,
  className = undefined
}) {
  const visible = (defs ?? []).filter(def => def !== null && def !== undefined && !excludeIds?.has(def.id));
  const builtin = visible.filter(def => def.locked === true);
  const user = visible.filter(def => def.locked !== true);
  const filterOption = (input, option) => {
    const query = String(input ?? '').trim().toLowerCase();
    if (query === '') return true;
    const props = option?.props ?? {};
    const label = String(props.children ?? '').toLowerCase();
    const source = String(props['data-source'] ?? '').toLowerCase();
    return label.includes(query) || source.includes(query);
  };
  const options = list => list.map(def => (
    <Select.Option key={def.id} value={def.id} data-source={metadataSourceOf(def, platforms, active)}>
      {def.label}
    </Select.Option>
  ));
  return (
    <Select
      size={size}
      className={className === undefined ? css.select : `${css.select} ${className}`}
      showSearch
      filterOption={filterOption}
      notFoundContent={t('noMetadataMatch')}
      value={value === '' || value === null ? undefined : value}
      placeholder={placeholder}
      onChange={onChange}
      disabled={disabled}
      style={style}
    >
      {builtin.length === 0 ? null : (
        <Select.OptGroup label={t('builtinGroup')}>
          {options(builtin)}
        </Select.OptGroup>
      )}
      {user.length === 0 ? null : (
        <Select.OptGroup label={t('mineGroup')}>
          {options(user)}
        </Select.OptGroup>
      )}
    </Select>
  );
}
