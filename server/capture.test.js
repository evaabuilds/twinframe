import test from 'node:test'
import assert from 'node:assert/strict'
import { openError } from './capture.js'
import { BLOCKED_MESSAGE } from './netguard.js'

test('a website that does not exist gives a clear message', () => {
  assert.match(openError('net::ERR_NAME_NOT_RESOLVED at https://no-such-site.example'), /couldn't find this website/)
})

test('a server that is down gives a clear message', () => {
  for (const code of ['ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_TIMED_OUT', 'ERR_ADDRESS_UNREACHABLE', 'ERR_EMPTY_RESPONSE']) {
    assert.match(openError(`net::${code} at https://x.example`), /didn't answer/, code)
  }
})

test('a bad certificate gives a clear message', () => {
  assert.match(openError('net::ERR_CERT_DATE_INVALID at https://x.example'), /certificate/)
  assert.match(openError('net::ERR_SSL_PROTOCOL_ERROR at https://x.example'), /certificate/)
})

test('a redirect stopped by the network guard says why', () => {
  assert.equal(openError('net::ERR_BLOCKED_BY_CLIENT at https://x.example'), BLOCKED_MESSAGE)
})

test('unclear errors do not stop the clone (old behaviour)', () => {
  assert.equal(openError('net::ERR_ABORTED at https://x.example'), null)
  assert.equal(openError('something else'), null)
  assert.equal(openError(), null)
})
