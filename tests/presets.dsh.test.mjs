import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
