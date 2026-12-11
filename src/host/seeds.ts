/** First-run metric definitions and the default card. */

export function seedDefs() {
  return [
    {
      id: 'sys-clock',
      label: '当前时间',
      preset: 'system',
      interface: 'clock',
      fields: { mode: 'time' },
      format: { kind: 'text', live: 'time' },
      display: { type: 'text', options: {} },
      extract: { value: '$' },
    },
    {
      id: 'sys-date',
      label: '日期',
      preset: 'system',
      interface: 'clock',
      fields: { mode: 'date' },
      format: { kind: 'text', live: 'date' },
      display: { type: 'text', options: {} },
      extract: { value: '$' },
    },
    {
      id: 'sys-ip',
      label: '公网 IP',
      preset: 'system',
      interface: 'public-ip',
      fields: {},
      format: { kind: 'text' },
      display: { type: 'text', options: {} },
      extract: { value: '$' },
    },
    {
      id: 'sys-hostname',
      label: '主机名',
      preset: 'system',
      interface: 'host',
      fields: { field: 'hostname' },
      format: { kind: 'text' },
      display: { type: 'text', options: {} },
      extract: { value: '$' },
    },
    {
      id: 'ds-balance',
      label: 'DeepSeek 余额',
      preset: 'deepseek',
      interface: 'account-balance',
      fields: { includeBonus: true },
      format: { kind: 'currency' },
      display: { type: 'text', options: {} },
      extract: { value: '$' },
    },
  ]
}

export function seedCard() {
  return {
    id: 'card-default',
    zone: 'top-right',
    label: null,
    hidden: false,
    rows: [
      { cells: [{ metric: 'sys-clock' }] },
      { cells: [{ metric: 'ds-balance' }] },
      { cells: [{ metric: 'sys-ip' }] },
    ],
  }
}