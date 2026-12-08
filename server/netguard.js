// NETWORK GUARD (protection against SSRF)
// Twinframe opens any link a visitor gives it. On a server, that is risky: a visitor could give
// an address INSIDE the server (like http://127.0.0.1:8080 or http://10.0.0.5) and use Twinframe
// to see private services that are normally closed to the internet.
// This file decides if an address is "public internet" (allowed) or "private / this machine" (blocked).
import dns from 'node:dns/promises'
import net from 'node:net'
import os from 'node:os'

export const BLOCKED_MESSAGE = "This address is only reachable inside a private network (like a home router, an office intranet or localhost), so Twinframe can't open it. Twinframe can open any website that is public on the internet."

// Private, local and special ranges that must never be opened.
const blockList = new net.BlockList()
for (const [ip, bits] of [
  ['0.0.0.0', 8],      // "this network"
  ['10.0.0.0', 8],     // private
  ['100.64.0.0', 10],  // carrier-grade NAT
  ['127.0.0.0', 8],    // this machine (loopback)
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],  // private
  ['192.0.0.0', 24],   // special
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15],  // benchmarking
  ['224.0.0.0', 4],    // multicast
  ['240.0.0.0', 4],    // reserved + broadcast
]) blockList.addSubnet(ip, bits, 'ipv4')
for (const [ip, bits] of [
  ['::', 128],         // unspecified
  ['::1', 128],        // this machine (loopback)
  ['fc00::', 7],       // private (unique local)
  ['fe80::', 10],      // link-local
  ['ff00::', 8],       // multicast
]) blockList.addSubnet(ip, bits, 'ipv6')

// The server's own addresses (e.g. its public IP): from inside, they can reach ports that the
// firewall hides from the internet, so only the normal web ports are allowed (see WEB_PORTS).
function ownAddresses() {
  const out = new Set()
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) out.add(a.address.toLowerCase())
  return out
}

// 'private' = never allowed. 'own' = this server's own public address. 'public' = normal internet.
function classifyIp(ip) {
  let addr = String(ip).toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) // IPv4 written as IPv6
  if (mapped) addr = mapped[1]
  const type = net.isIP(addr)
  if (!type) return 'private' // not a real IP: refuse to be safe
  if (blockList.check(addr, type === 4 ? 'ipv4' : 'ipv6')) return 'private'
  return ownAddresses().has(addr) ? 'own' : 'public'
}

// Websites hosted on THIS same server (e.g. buddybox.evaabuilds.com) are public too, so they are
// allowed on the normal web ports 80 and 443. Other ports of this server stay blocked, because
// from inside they could reach services that the firewall hides from the internet.
const WEB_PORTS = new Set([80, 443])

export function isBlockedIp(ip, port) {
  const kind = classifyIp(ip)
  if (kind === 'private') return true
  if (kind === 'own') return !WEB_PORTS.has(+port)
  return false
}

const defaultPort = (u) => +u.port || (/^(https|wss):$/.test(u.protocol) ? 443 : 80)

// Remembers answers for a short time, so a page with 200 files does not ask DNS 200 times.
const cache = new Map()
const CACHE_MS = 60_000

export async function isBlockedHost(hostname, port = 443) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true
  if (net.isIP(host)) return isBlockedIp(host, port)
  const hit = cache.get(host)
  let addrs = hit && Date.now() - hit.at < CACHE_MS ? hit.addrs : null
  if (!addrs) {
    try { addrs = (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address) } catch { addrs = [] }
    cache.set(host, { addrs, at: Date.now() })
  }
  // name does not exist: nothing private to reach, the normal "could not open" error will show
  if (addrs.length === 0) return false
  // if ANY address of the name is private, block it (a public name can secretly point inside)
  return addrs.some((a) => isBlockedIp(a, port))
}

// Throws a clear error if the link is not a public http(s) website.
export async function assertPublicUrl(url) {
  let u
  try { u = new URL(url) } catch { throw new Error('Please give a full link starting with http:// or https://') }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Please give a full link starting with http:// or https://')
  if (await isBlockedHost(u.hostname, defaultPort(u))) throw new Error(BLOCKED_MESSAGE)
  return u
}

// Robot browser tabs: check EVERY request the page makes (page, redirects, images, scripts, fetch calls).
// A public page could otherwise ask the robot browser to load something private.
export async function guardPage(page) {
  if (page.__tfGuarded) return
  page.__tfGuarded = true
  await page.setRequestInterception(true)
  page.on('request', async (req) => {
    if (req.isInterceptResolutionHandled()) return
    let u
    try { u = new URL(req.url()) } catch { return req.abort('blockedbyclient').catch(() => {}) }
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return req.continue().catch(() => {})
    if (!/^(https?|wss?):$/.test(u.protocol) || await isBlockedHost(u.hostname, defaultPort(u))) return req.abort('blockedbyclient').catch(() => {})
    return req.continue().catch(() => {})
  })
}

// fetch() for the live mirror: follows redirects itself, checking each new address.
export async function safeFetch(url, options = {}, maxRedirects = 5) {
  let current = url
  for (let i = 0; i <= maxRedirects; i++) {
    await assertPublicUrl(current)
    const res = await fetch(current, { ...options, redirect: 'manual' })
    const loc = res.headers.get('location')
    if (options.redirect === 'manual' || res.status < 300 || res.status > 399 || !loc) return res
    current = new URL(loc, current).href
  }
  throw new Error('Too many redirects')
}
