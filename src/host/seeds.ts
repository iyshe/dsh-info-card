/** First-run user definitions, the seeded Ark platform and the default card. */
export function seedDefs() {
  return [
    {
      id: 'ds-balance',
      label: 'DeepSeek 余额',
      platform: 'dsh',
      value: { kind: 'expression', expression: '$dshBalance(includeBonus: true)' },
      format: { kind: 'currency' },
      display: { type: 'text', options: {} },
    },
  ]
}

/** A user platform so the built-in Ark items have somewhere to read from. */
export function seedPlatforms() {
  return [
    {
      id: 'ark',
      label: '火山方舟',
      params: [
        { key: 'region', label: '区域', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
        { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: '' },
        { key: 'secretAccessKey', label: 'SecretAccessKey', type: 'secret', ref: 'IC_ARK' },
      ],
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
