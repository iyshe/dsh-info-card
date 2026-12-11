/** First-run user definitions and the default card. */
export function seedDefs() {
  return [
    {
      id: 'ds-balance',
      label: 'DeepSeek 余额',
      preset: 'dsh',
      interface: 'balance',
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