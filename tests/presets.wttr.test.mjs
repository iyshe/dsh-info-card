import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/host/scheduler.ts'
import { wttr } from '../src/host/presets/wttr.ts'

const FIXTURE = {
  current_condition: [{
    temp_C: '9',
    FeelsLikeC: '8',
    humidity: '70',
    windspeedKmph: '9',
    winddir16Point: 'NNE',
    weatherDesc: [{ value: 'Smoky haze' }],
  }],
  weather: [
    { mintempC: '5', maxtempC: '9' },
    { mintempC: '8', maxtempC: '12' },
  ],
}

function def(id, interfaceId, city) {
  return {
    id,
    label: id,
    preset: 'wttr',
    interface: interfaceId,
    fields: { city },
    format: { kind: 'text' },
    display: { type: 'text' },
    extract: { value: '$' },
  }
}

function env({ body = FIXTURE, status = 200, contentType = 'application/json', requests = [] } = {}) {
  return {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: {},
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async url => {
      requests.push(url)
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'content-type': contentType },
      })
    },
  }
}

test('every weather interface returns its value in celsius', async () => {
  const defs = [
    def('t', 'current-temp', 'Shanghai'),
    def('f', 'feels-like', 'Shanghai'),
    def('h', 'humidity', 'Shanghai'),
    def('w', 'wind', 'Shanghai'),
    def('c', 'condition', 'Shanghai'),
    def('today', 'today-range', 'Shanghai'),
    def('tomorrow', 'tomorrow-range', 'Shanghai'),
  ]
  const metrics = await wttr.read(defs, env())
  assert.equal(metrics.get('t').text, '9°C')
  assert.equal(metrics.get('f').text, '8°C')
  assert.equal(metrics.get('h').text, '70%')
  assert.equal(metrics.get('w').text, '9 km/h NNE')
  assert.equal(metrics.get('c').text, 'Smoky haze')
  assert.equal(metrics.get('today').text, '5–9°C')
  assert.equal(metrics.get('tomorrow').text, '8–12°C')
})

test('one request serves every item of the same city', async () => {
  const requests = []
  const defs = [
    def('a', 'current-temp', 'Shanghai'),
    def('b', 'humidity', 'Shanghai'),
    def('c', 'current-temp', 'Beijing'),
  ]
  const scheduler = new Scheduler()
  const result = await scheduler.refresh(defs, new Map([['wttr', wttr]]), env({ requests }))
  assert.equal(requests.length, 2, 'two cities, two requests')
  assert.equal(result.metrics.filter(metric => metric.status === 'ok').length, 3)
})

test('a city with no name never reaches the network', async () => {
  const requests = []
  const metrics = await wttr.read([def('empty', 'current-temp', '   ')], env({ requests }))
  assert.equal(requests.length, 0)
  assert.equal(metrics.get('empty').status, 'unconfigured')
  assert.equal(metrics.get('empty').reason, 'missing-city')
})

test('upstream failures degrade to unavailable', async () => {
  const unavailable = await wttr.read([def('x', 'current-temp', 'Shanghai')], env({ status: 503, body: 'busy' }))
  assert.equal(unavailable.get('x').status, 'error')
  assert.equal(unavailable.get('x').text, '—')

  const notJson = await wttr.read([def('y', 'current-temp', 'Shanghai')], env({ body: 'plain text', contentType: 'text/html' }))
  assert.equal(notJson.get('y').status, 'error')
  assert.equal(notJson.get('y').error.code, 'not-json')

  const malformed = await wttr.read([def('z', 'current-temp', 'Shanghai')], env({ body: { weather: [] } }))
  assert.equal(malformed.get('z').status, 'error')
  assert.equal(malformed.get('z').error.code, 'invalid-weather-response')
})

test('wttr JSON served as text/plain is still accepted', async () => {
  const metrics = await wttr.read([def('t', 'current-temp', 'Shanghai')], env({ contentType: 'text/plain' }))
  assert.equal(metrics.get('t').status, 'ok')
  assert.equal(metrics.get('t').text, '9°C')

  const invalid = await wttr.read([def('bad', 'current-temp', 'Shanghai')], env({ body: 'not json', contentType: 'text/plain' }))
  assert.equal(invalid.get('bad').status, 'error')
  assert.equal(invalid.get('bad').error.code, 'invalid-json')
})

test('a non-ascii city is percent-encoded', async () => {
  const requests = []
  await wttr.read([def('bj', 'current-temp', '北京')], env({ requests }))
  assert.equal(requests.length, 1)
  assert.ok(requests[0].includes('%E5%8C%97%E4%BA%AC'), requests[0])
})
