import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatTime,
  now,
  md5,
  sha256,
  hmac,
  base64,
  urlencode,
  sort,
  join,
  sum,
  randomInt,
  toNumber,
  toText,
  toBoolean,
} from '../src/host/core/functions.pure.ts'

test('formatTime renders the supported tokens in local time', () => {
  const at = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(formatTime(at, 'YYYY-MM-DD HH:mm:ss'), '2026-01-02 03:04:05')
  assert.equal(formatTime(at), '03:04')
  assert.equal(formatTime(at, 'YYYY/MM/DD'), '2026/01/02')
  assert.equal(formatTime(undefined), '')
})

test('digests and encodings match known vectors', () => {
  assert.equal(md5('hello'), '5d41402abc4b2a76b9719d911017c592')
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(hmac('key', 'The quick brown fox jumps over the lazy dog'), 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8')
  assert.equal(base64('hello'), 'aGVsbG8=')
  assert.equal(urlencode('a b&c'), 'a%20b%26c')
})

test('list helpers split, sort and join', () => {
  assert.deepEqual(sort('b, a ,c'), ['a', 'b', 'c'])
  assert.equal(join(['a', 'b'], '-'), 'a-b')
  assert.equal(join('a, b', ' '), 'a b')
  assert.deepEqual(sort(''), [])
})

test('now returns epoch milliseconds', () => {
  const value = now()
  assert.equal(typeof value, 'number')
  assert.ok(value > 0)
})

test('numeric, text and boolean conversions are explicit', () => {
  assert.equal(toNumber('42'), 42)
  assert.equal(toNumber(' 3.5 '), 3.5)
  assert.equal(toNumber('x'), undefined)
  assert.equal(toText(42), '42')
  assert.equal(toBoolean('yes'), true)
  assert.equal(toBoolean('off'), false)
  assert.equal(toBoolean('maybe'), undefined)
})

test('sum adds numbers and randomInt stays inside its inclusive range', () => {
  assert.equal(sum([1, 2, 3]), 6)
  assert.throws(() => sum([1, 'x']), error => error.code === 'invalid-value')
  assert.equal(randomInt(1, 1), 1)
  for (let index = 0; index < 50; index++) {
    const value = randomInt(1, 6)
    assert.ok(Number.isInteger(value) && value >= 1 && value <= 6)
  }
  assert.throws(() => randomInt(5, 1), error => error.code === 'invalid-value')
})
