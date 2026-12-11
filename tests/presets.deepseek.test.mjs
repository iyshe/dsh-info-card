import test from 'node:test'
import assert from 'node:assert/strict'
import { deepseek } from '../src/host/presets/deepseek.ts'

const defs = [{ id: 'ds', label: '余额', preset: 'deepseek', interface: 'account-balance', format: { kind: 'currency' }, display: { type: 'text' }, fields: { includeBonus: true } }]

function accountWith(balance) {
  return {
    async getState() {
      return { status: 'credential-stored', links: { usageUrl: 'https://platform.deepseek.com/usage' } }
    },
    async getBalance() {
      return balance
    },
  }
}

function envWith(account) {
  return {
    locale: 'en',
    version: '0.1.0',
    getAccount: () => account,
    resolveCredential: async () => undefined,
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 0 }),
    fetchPolicy: {},
  }
}

test('DeepSeek balance maps to a currency metric with a bonus note', async () => {
  const account = accountWith({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '12.34' }],
    bonusWallets: [{ currency: 'CNY', balance: '2.00' }],
  })
  const metrics = await deepseek.read(defs, envWith(account))
  const metric = metrics.get('ds')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, '¥12.34')
  assert.equal(metric.note, '赠 ¥2.00')
  assert.equal(metric.link.url, 'https://platform.deepseek.com/usage')
})

test('a signed-out DeepSeek account is unconfigured, never zero', async () => {
  const account = {
    async getState() {
      return { status: 'signed-out', links: { usageUrl: 'https://platform.deepseek.com/usage' } }
    },
  }
  const metrics = await deepseek.read(defs, envWith(account))
  assert.equal(metrics.get('ds').status, 'unconfigured')
  assert.equal(metrics.get('ds').value, undefined)
})

test('a missing account service is unconfigured', async () => {
  const metrics = await deepseek.read(defs, { ...envWith(undefined), getAccount: () => undefined })
  assert.equal(metrics.get('ds').status, 'unconfigured')
})