import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dsh, dshRuntime, formatDuration, formatMegabytes } from '../src/host/presets/dsh.ts'

const def = field => ({
  id: field,
  label: field,
  preset: 'dsh',
  interface: 'info',
  fields: { field },
  format: { kind: 'text' },
  display: { type: 'text' },
  extract: { value: '$' },
})

const env = dshOverride => ({ locale: 'en', version: '0.1.0', fetchPolicy: {}, dsh: dshOverride })

test('dsh serves runtime facts from the host process', async () => {
  const metrics = await dsh.read([
    def('version'), def('profile'), def('home'), def('uptime'), def('memory'), def('node'), def('electron'),
  ], env({
    version: '0.2.2-rc.5',
    profile: 'desktop',
    home: 'D:/app/dsh',
    node: '24.21.0',
    electron: '40.0.0',
    uptime: 7380,
    memory: 314_572_800,
  }))
  assert.equal(metrics.get('version').text, '0.2.2-rc.5')
  assert.equal(metrics.get('profile').text, 'desktop')
  assert.equal(metrics.get('home').text, 'D:/app/dsh')
  assert.equal(metrics.get('uptime').text, '2h 3m')
  assert.equal(metrics.get('memory').text, '300 MB')
  assert.equal(metrics.get('node').text, '24.21.0')
  assert.equal(metrics.get('electron').text, '40.0.0')
})

test('unavailable facts show a placeholder, never a fabricated value', async () => {
  const metrics = await dsh.read([def('version'), def('profile'), def('home')], env({
    version: '',
    profile: '',
    home: '',
  }))
  for (const id of ['version', 'profile', 'home']) {
    assert.equal(metrics.get(id).status, 'ok')
    assert.equal(metrics.get(id).text, '—')
  }
})

test('the running version falls back to the packaged manifest without the env var', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-'))
  const packageDir = join(root, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh')
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '9.9.9' }))

  const fromArgv = dshRuntime({ dsh: {} }, {
    env: {},
    argv: ['electron', join(root, 'app.asar', 'dsh-desktop-host', 'lib', 'index.js'), join(root, 'app.asar', 'dsh')],
    resourcesPath: '',
  })
  assert.equal(fromArgv.version, '9.9.9')
  assert.equal(fromArgv.home, packageDir)

  const fromResources = dshRuntime({ dsh: {} }, {
    env: {},
    argv: ['electron'],
    resourcesPath: root,
  })
  assert.equal(fromResources.version, '9.9.9')
  assert.equal(fromResources.home, packageDir)

  const fromEnv = dshRuntime({ dsh: {} }, {
    env: { DSH_INSTALL_DIR: packageDir, DSH_PROFILE: 'desktop' },
    argv: ['electron'],
    resourcesPath: '',
  })
  assert.equal(fromEnv.version, '9.9.9')
  assert.equal(fromEnv.profile, 'desktop')
})

test('dsh never requires a session service', async () => {
  const metrics = await dsh.read([def('uptime')], { locale: 'en', version: '0.1.0', fetchPolicy: {} })
  const uptime = metrics.get('uptime')
  assert.equal(uptime.status, 'ok')
  assert.match(uptime.text, /^(\d+d \d+h|\d+h \d+m|\d+m|\d+s)$/)
})

test('duration and memory formatting stay compact', () => {
  assert.equal(formatDuration(59), '59s')
  assert.equal(formatDuration(60), '1m')
  assert.equal(formatDuration(3660), '1h 1m')
  assert.equal(formatDuration(90_000), '1d 1h')
  assert.equal(formatMegabytes(0), '0 MB')
  assert.equal(formatMegabytes(1_048_576), '1 MB')
})

const balanceDef = {
  id: 'ds', label: '余额', preset: 'dsh', interface: 'balance',
  format: { kind: 'currency' }, display: { type: 'text' }, fields: { includeBonus: true },
}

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

function accountEnv(account) {
  return {
    locale: 'en',
    version: '0.1.0',
    getAccount: () => account,
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 0 }),
    fetchPolicy: {},
  }
}

test('the DSH platform carries the account balance', async () => {
  const account = accountWith({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '12.34' }],
    bonusWallets: [{ currency: 'CNY', balance: '2.00' }],
  })
  const metric = (await dsh.read([balanceDef], accountEnv(account))).get('ds')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, '¥12.34')
  assert.equal(metric.note, '赠 ¥2.00')
  assert.equal(metric.link.url, 'https://platform.deepseek.com/usage')
})

test('the bonus note can be turned off per item', async () => {
  const account = accountWith({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '12.34' }],
    bonusWallets: [{ currency: 'CNY', balance: '2.00' }],
  })
  const metric = (await dsh.read([{ ...balanceDef, fields: { includeBonus: false } }], accountEnv(account))).get('ds')
  assert.equal(metric.note, undefined)
})

test('a signed-out account is unconfigured, never zero', async () => {
  const account = { async getState() { return { status: 'signed-out', links: {} } } }
  const metric = (await dsh.read([balanceDef], accountEnv(account))).get('ds')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.value, undefined)
})

test('a missing account service is unconfigured', async () => {
  const metric = (await dsh.read([balanceDef], accountEnv(undefined))).get('ds')
  assert.equal(metric.status, 'unconfigured')
})

test('runtime and balance resolve in one read', async () => {
  const account = accountWith({
    status: 'ready',
    value: [{ currency: 'CNY', balance: '1.00' }],
    bonusWallets: [],
  })
  const metrics = await dsh.read([balanceDef, def('uptime')], accountEnv(account))
  assert.equal(metrics.get('ds').status, 'ok')
  assert.equal(metrics.get('uptime').status, 'ok')
  assert.match(metrics.get('uptime').text, /^(\d+d \d+h|\d+h \d+m|\d+m|\d+s)$/)
})

test('the platform status follows the account session', async () => {
  assert.equal(await dsh.statusHook(accountEnv(accountWith({ status: 'ready', value: [] }))), 'signed-in')
  assert.equal(await dsh.statusHook(accountEnv({ async getState() { return { status: 'signed-out' } } })), 'signed-out')
  assert.equal(await dsh.statusHook({ getAccount: () => undefined }), 'signed-out')
})

const usageFixture = name => JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'deepseek-usage', name), 'utf8'),
)
const NORMAL_KEY = '11111111-1111-4111-8111-111111111111'

const usageDef = (scope, metric = 'cost', window = 'today', keyId) => ({
  id: `${scope}-${metric}-${window}`,
  label: 'usage',
  preset: 'dsh',
  interface: 'usage',
  fields: { scope, window, metric, ...(keyId === undefined ? {} : { keyId }) },
  format: { kind: metric === 'tokens' ? 'tokens' : 'currency' },
  display: { type: 'text' },
  extract: { value: '$' },
})

function usageEnv(payload, { session = { origin: 'https://platform.deepseek.com', token: 'session-token' }, fail = false, onRequest } = {}) {
  return {
    locale: 'en',
    version: '0.1.0',
    getAccount: () => accountWith({ status: 'ready', value: [] }),
    getPlatformSession: async () => session,
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 28_800 }),
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 262_144 },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async (url, init) => {
      onRequest?.(url, init)
      if (fail) throw new Error('network down')
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  }
}

test('the signed-in account reads all three usage scopes', async () => {
  const amount = usageFixture('amount-today.json')
  const cost = usageFixture('cost-today.json')

  const accountCost = (await dsh.read([usageDef('account', 'cost')], usageEnv(cost))).get('account-cost-today')
  assert.equal(accountCost.status, 'ok')
  assert.equal(accountCost.kind, 'currency')
  assert.equal(accountCost.text, '¥3.87')
  assert.equal(accountCost.link, undefined)

  const harnessTokens = (await dsh.read([usageDef('dsh', 'tokens')], usageEnv(amount))).get('dsh-tokens-today')
  assert.equal(harnessTokens.status, 'ok')
  assert.equal(harnessTokens.value, 1_635_999)
  assert.equal(harnessTokens.text, '1.6M')

  const keyCost = (await dsh.read([usageDef('key', 'cost', 'today', NORMAL_KEY)], usageEnv(cost))).get('key-cost-today')
  assert.equal(keyCost.status, 'ok')
  assert.equal(keyCost.text, '¥3.53')
})

test('the request carries the session header and the local-day window', async () => {
  let seen
  const def = usageDef('account', 'cost')
  await dsh.read([def], usageEnv(usageFixture('cost-today.json'), {
    onRequest: (url, init) => { seen = { url, init } },
  }))
  assert.match(seen.url, /\/api\/v0\/usage\/by_api_key\/cost\?/)
  assert.match(seen.url, /tz=28800/)
  assert.equal(seen.init.headers['x-dsh-auth-token'], 'session-token')
  const start = Number(new URL(seen.url).searchParams.get('start'))
  const end = Number(new URL(seen.url).searchParams.get('end'))
  assert.equal(end - start, 86_400)
})

test('the month window runs from the first of the month to the end of today', async () => {
  let seen
  const def = usageDef('account', 'tokens', 'month')
  const metric = (await dsh.read([def], usageEnv(usageFixture('amount-today.json'), {
    onRequest: (url) => { seen = url },
  }))).get('account-tokens-month')
  assert.equal(metric.status, 'ok')
  const start = Number(new URL(seen).searchParams.get('start'))
  const end = Number(new URL(seen).searchParams.get('end'))
  assert.equal((end - start) % 86_400, 0)
  assert.ok(end - start > 86_400)
})

test('a signed-out account is unconfigured, never zero', async () => {
  let calls = 0
  const def = usageDef('account', 'cost')
  const metric = (await dsh.read([def], usageEnv(usageFixture('cost-today.json'), {
    session: null, onRequest: () => { calls += 1 },
  }))).get('account-cost-today')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.value, undefined)
  assert.equal(metric.link.url, 'https://platform.deepseek.com/usage')
  assert.equal(calls, 0)
})

test('a failed usage request is an error, never zero', async () => {
  const def = usageDef('account', 'cost')
  const metric = (await dsh.read([def], usageEnv(usageFixture('cost-today.json'), { fail: true }))).get('account-cost-today')
  assert.equal(metric.status, 'error')
  assert.equal(metric.value, undefined)
})

test('an expired token is unconfigured rather than a zero balance', async () => {
  const def = usageDef('dsh', 'tokens')
  const metric = (await dsh.read([def], usageEnv({ code: 40_003, msg: 'Authorization Failed', data: null }))).get('dsh-tokens-today')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.reason, 'signed-out')
})

test('the key scope needs a tracking id', async () => {
  let calls = 0
  const metric = (await dsh.read([usageDef('key', 'cost')], usageEnv(usageFixture('cost-today.json'), {
    onRequest: () => { calls += 1 },
  }))).get('key-cost-today')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.reason, 'missing-key')
  assert.equal(calls, 0)
})

test('cost and tokens of the same scope use separate requests', async () => {
  let calls = 0
  const defs = [usageDef('account', 'cost'), usageDef('account', 'tokens')]
  const env = usageEnv(usageFixture('cost-today.json'), { onRequest: () => { calls += 1 } })
  await dsh.read(defs, env)
  assert.equal(calls, 2)
})

test('a readout that no longer exists is unconfigured and fetches nothing', async () => {
  let calls = 0
  const def = { ...usageDef('account', 'cost'), interface: 'gone' }
  const metric = (await dsh.read([def], usageEnv(usageFixture('cost-today.json'), {
    onRequest: () => { calls += 1 },
  }))).get('account-cost-today')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.reason, 'unknown-readout')
  assert.equal(calls, 0)
})
