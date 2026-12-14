import test from 'node:test'
import assert from 'node:assert/strict'
import { system } from '../src/host/presets/system.ts'

test('system preset serves a live clock and host fields without network access', async () => {
  const env = { locale: 'en', version: '0.1.0', fetchPolicy: {} }
  const clock = {
    id: 'clock', label: 'time', preset: 'system', interface: 'clock', fields: { mode: 'time' },
    format: { kind: 'text', live: 'time' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const clocked = (await system.read([clock], env)).get('clock')
  assert.equal(clocked.status, 'ok')
  assert.equal(clocked.format.live, 'time')

  const host = {
    id: 'host', label: 'host', preset: 'system', interface: 'host', fields: { field: 'hostname' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const hosted = (await system.read([host], env)).get('host')
  assert.equal(hosted.status, 'ok')
  assert.equal(typeof hosted.text, 'string')
  assert.ok(hosted.text.length > 0)
})

test('local ip picks the first non-loopback ipv4 and degrades without one', async () => {
  const def = {
    id: 'local', label: 'local', preset: 'system', interface: 'host', fields: { field: 'localIp' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const env = {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: {},
    networkInterfaces: {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      eth: [{ address: '192.168.1.9', family: 'IPv4', internal: false }],
    },
  }
  const served = (await system.read([def], env)).get('local')
  assert.equal(served.status, 'ok')
  assert.equal(served.text, '192.168.1.9')

  const missing = (await system.read([def], {
    ...env,
    networkInterfaces: { lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] },
  })).get('local')
  assert.equal(missing.status, 'error')
  assert.equal(missing.error.code, 'no-local-address')
})

test('the host interface declares the local ip field', () => {
  const host = system.interfaces.find(entry => entry.id === 'host')
  assert.ok(host.fields[0].options.includes('localIp'))
})

function publicIpDef() {
  return {
    id: 'ip', label: 'ip', preset: 'system', interface: 'public-ip', fields: {},
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
}

test('public ip falls back to the next provider when the first one fails', async () => {
  const calls = []
  const env = {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: {},
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async url => {
      calls.push(url)
      if (url.includes('api64.ipify.org')) throw new Error('connection reset')
      return new Response(JSON.stringify({ ip: '203.0.113.9' }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  }
  const metric = (await system.read([publicIpDef()], env)).get('ip')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, '203.0.113.9')
  assert.equal(calls.length, 2)
})

test('public ip stays unavailable when every provider fails', async () => {
  const env = {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: {},
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async () => {
      throw new Error('offline')
    },
  }
  const metric = (await system.read([publicIpDef()], env)).get('ip')
  assert.equal(metric.status, 'error')
  assert.equal(metric.text, '—')
})
test('the system field shows a friendly platform name', async () => {
  const def = {
    id: 'os', label: 'os', preset: 'system', interface: 'host', fields: { field: 'os' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
  const metric = (await system.read([def], { locale: 'en', version: '0.1.0', fetchPolicy: {} })).get('os')
  const expected = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : process.platform === 'linux' ? 'Linux' : process.platform
  assert.equal(metric.text, expected)
})

function locationDef() {
  return {
    id: 'loc', label: 'loc', preset: 'system', interface: 'location', fields: {},
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }
}

function locationEnv(fetchImpl) {
  return {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: {},
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl,
  }
}

test('location reads the city from the first provider that answers', async () => {
  const calls = []
  const metric = (await system.read([locationDef()], locationEnv(async url => {
    calls.push(url)
    return new Response(JSON.stringify({ ip: '203.0.113.9', city: 'Shanghai' }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }))).get('loc')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, 'Shanghai')
  assert.equal(calls.length, 1)
  assert.match(calls[0], /ipinfo\.io/)
})

test('location falls back when the first provider has no city', async () => {
  const calls = []
  const metric = (await system.read([locationDef()], locationEnv(async url => {
    calls.push(url)
    const body = url.includes('ipinfo.io') ? { ip: '203.0.113.9' } : { city: 'Hangzhou' }
    return new Response(JSON.stringify(body), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }))).get('loc')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, 'Hangzhou')
  assert.equal(calls.length, 2)
  assert.match(calls[1], /ipwho\.is/)
})

test('location stays unavailable when no provider yields a city', async () => {
  const metric = (await system.read([locationDef()], locationEnv(async url => {
    const body = url.includes('ipinfo.io') ? { ip: '203.0.113.9' } : { city: '   ' }
    return new Response(JSON.stringify(body), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }))).get('loc')
  assert.equal(metric.status, 'error')
  assert.equal(metric.text, '—')
  assert.equal(metric.error.code, 'invalid-location-response')
})

test('location provider failures never fabricate a city', async () => {
  const metric = (await system.read([locationDef()], locationEnv(async () => {
    throw new Error('offline')
  }))).get('loc')
  assert.equal(metric.status, 'error')
  assert.equal(metric.text, '—')
})

test('the location interface is shaped and declares no fields', () => {
  const location = system.interfaces.find(entry => entry.id === 'location')
  assert.notEqual(location, undefined)
  assert.equal(location.shaped, true)
  assert.deepEqual(location.fields, [])
  assert.equal(system.sourceKey(locationDef()), 'system:location')
  assert.equal(system.sourceKey({ ...locationDef(), id: 'other' }), 'system:location')
})
