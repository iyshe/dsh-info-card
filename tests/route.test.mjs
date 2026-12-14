import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { CHANNEL, registerInfoCardRoute } from '../src/host/channel/route.ts'

/**
 * The route used to call `connection.requestRejection`, which DSH 0.3.0 removed.
 * These tests register the real route against the current carrier contract —
 * a web server that admits the route and hands over the Peer — so a call to a
 * missing connection member fails here instead of leaving the panel blank.
 */

function fakePeer(kind = 'owner') {
  return { principal: { kind }, signal: new AbortController().signal }
}

function fakeRequest({ method = 'POST', path = `${CHANNEL}/definitions`, headers = {}, body = '{}' } = {}) {
  const emitter = new EventEmitter()
  emitter.method = method
  emitter.url = path
  emitter.headers = { host: '127.0.0.1:49654', 'content-type': 'application/json', ...headers }
  if (body !== undefined) {
    setImmediate(() => {
      if (body !== '') emitter.emit('data', Buffer.from(body))
      emitter.emit('end')
    })
  }
  return emitter
}

function fakeResponse() {
  return {
    status: undefined,
    headers: undefined,
    body: '',
    ended: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers ?? {}
    },
    end(text) {
      if (text !== undefined) this.body = String(text)
      this.ended = true
    },
  }
}

/** A carrier with the DSH 0.3.0 connection contract: `admit` only. */
function fakeSub({ admitPeer, admitRejection } = {}) {
  const routes = new Map()
  const admissions = []
  const connection = {
    admit(request) {
      admissions.push(request)
      if (admitRejection !== undefined) return { rejection: admitRejection }
      if (admitPeer !== undefined) return { peer: admitPeer }
      return { rejection: 401 }
    },
  }
  const sub = {
    effect: (fn) => fn(),
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    connection,
  }
  const handled = []
  const handler = async (endpoint, payload, signal) => {
    handled.push({ endpoint, payload, signal })
    return { ok: true, value: { endpoint } }
  }
  registerInfoCardRoute(sub, handler)
  return { sub, route: routes.get(CHANNEL), handled, admissions }
}

test('an owner request reaches the handler with the carrier peer', async () => {
  const { sub, route, handled } = fakeSub()
  assert.equal(typeof route.handler, 'function')
  // The regression: 0.3.0 has no `requestRejection` to pre-check with.
  assert.equal('requestRejection' in sub.connection, false)

  const response = fakeResponse()
  await route.handler(fakeRequest({ body: '{"locale":"zh"}' }), response, fakePeer())

  assert.equal(response.status, 200)
  assert.equal(response.headers['content-type'], 'application/json; charset=utf-8')
  assert.deepEqual(JSON.parse(response.body), { ok: true, value: { endpoint: 'definitions' } })
  assert.equal(handled.length, 1)
  assert.equal(handled[0].endpoint, 'definitions')
  assert.deepEqual(handled[0].payload, { locale: 'zh' })
  assert.ok(handled[0].signal instanceof AbortSignal)
})

test('a carrier that passes no peer still authenticates through admit', async () => {
  const peer = fakePeer()
  const { route, admissions, handled } = fakeSub({ admitPeer: peer })
  const request = fakeRequest()
  const response = fakeResponse()

  await route.handler(request, response, undefined)

  assert.equal(response.status, 200)
  assert.equal(handled.length, 1)
  assert.equal(admissions.length, 1)
  assert.deepEqual(admissions[0].headers, request.headers)
})

test('an unauthenticated request is refused before the handler runs', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest(), response, undefined)

  assert.equal(response.status, 401)
  assert.equal(response.body, 'unauthorized')
  assert.equal(handled.length, 0)
})

test('a rejected admission keeps its status', async () => {
  const { route, handled } = fakeSub({ admitRejection: 403 })
  const response = fakeResponse()

  await route.handler(fakeRequest(), response, undefined)

  assert.equal(response.status, 403)
  assert.equal(response.body, 'forbidden')
  assert.equal(handled.length, 0)
})

test('a non-owner principal is refused', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest(), response, fakePeer('guest'))

  assert.equal(response.status, 403)
  assert.equal(response.body, 'forbidden')
  assert.equal(handled.length, 0)
})

test('only POST is accepted', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest({ method: 'GET', body: undefined }), response, fakePeer())

  assert.equal(response.status, 405)
  assert.equal(response.headers.allow, 'POST')
  assert.equal(handled.length, 0)
})

test('a path without an endpoint is not found', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest({ path: CHANNEL }), response, fakePeer())

  assert.equal(response.status, 404)
  assert.equal(handled.length, 0)
})

test('the channel only speaks JSON', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest({ headers: { 'content-type': 'text/plain' } }), response, fakePeer())

  assert.equal(response.status, 415)
  assert.equal(handled.length, 0)
})

test('a malformed body answers 400 with a stable code', async () => {
  const { route, handled } = fakeSub()
  const response = fakeResponse()

  await route.handler(fakeRequest({ body: 'not json' }), response, fakePeer())

  assert.equal(response.status, 400)
  assert.equal(JSON.parse(response.body).error.code, 'bad-json')
  assert.equal(handled.length, 0)
})