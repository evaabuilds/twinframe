// Run with: node --test server/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isBlockedIp, isBlockedHost, assertPublicUrl } from './netguard.js'

test('private and local IPs are blocked', () => {
  for (const ip of ['127.0.0.1', '127.9.9.9', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '[::1]'])
    assert.equal(isBlockedIp(ip), true, ip)
})

test('public IPs are allowed', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'])
    assert.equal(isBlockedIp(ip), false, ip)
})

test('localhost names are blocked', async () => {
  for (const h of ['localhost', 'LOCALHOST', 'app.localhost', 'localhost.']) assert.equal(await isBlockedHost(h), true, h)
})

test('assertPublicUrl refuses tricky private links', async () => {
  for (const url of ['http://127.0.0.1:8093/api/', 'http://localhost:5310', 'http://[::1]/', 'http://0x7f000001/',
    'http://2130706433/', 'http://127.1/', 'http://169.254.169.254/latest/meta-data/', 'file:///etc/passwd', 'ftp://example.com'])
    await assert.rejects(assertPublicUrl(url), url)
})

test('assertPublicUrl allows normal websites', async () => {
  for (const url of ['https://example.com', 'https://github.com/evaabuilds'])
    assert.equal((await assertPublicUrl(url)).protocol.startsWith('http'), true)
})
