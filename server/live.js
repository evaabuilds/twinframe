// LIVE MODE: a small "mirror" server on its own port (5174).
// When the preview asks http://localhost:5174/some/page, we fetch https://real-site.com/some/page
// and pass it on. To the website's own code it looks like it runs on its normal paths,
// so its JavaScript, 3D models and animations load and keep working.
// The main page's HTML can be replaced with your edited version, so your edits show live.
import http from 'node:http'
import { assertPublicUrl, safeFetch } from './netguard.js'

// Kept on globalThis so it survives when Vite reloads this file (the server keeps running).
const S = (globalThis.__twinframeLive ??= { target: null, mainPath: '/', editedHtml: null, started: false })
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36'

// Ports and address can be changed with settings in .env.local (needed on a server/VPS):
//   TF_LIVE_PORT=5174                       which port the mirror listens on (on this machine only)
//   TF_LIVE_PUBLIC_URL=https://my-vps:8444  the address the BROWSER uses to reach the mirror
export const livePort = () => +process.env.TF_LIVE_PORT || 5174
const livePublic = () => (process.env.TF_LIVE_PUBLIC_URL || `http://localhost:${livePort()}`).replace(/\/$/, '')

// A tiny script we add to the page so it opens already scrolled to the part you chose.
const jumpScript = (y) => `<script>addEventListener('load',()=>setTimeout(()=>scrollTo({top:${y},behavior:'instant'}),1200))</script>`
function withJump(html) { return S.scrollY > 0 ? html.replace(/<\/body>/i, jumpScript(S.scrollY) + '</body>') : html }

export async function setLiveSite(url, scrollY = 0) {
  const u = await assertPublicUrl(url) // never mirror a private / local address
  S.scrollY = Math.max(0, Math.round(+scrollY || 0))
  S.target = u.origin
  S.mainPath = u.pathname + u.search
  S.editedHtml = null
  return `${livePublic()}${S.mainPath}`
}
export function setLiveHtml(html) { S.editedHtml = html }
export async function getLiveHtml() {
  if (S.editedHtml) return S.editedHtml
  const r = await safeFetch(S.target + S.mainPath, { headers: { 'User-Agent': UA } })
  return r.text()
}

export function startLiveServer() {
  // the newest version of the handler is always used, even after Vite reloads this file
  S.handler = handle
  if (S.started) return
  S.started = true
  http.createServer((req, res) => S.handler(req, res))
    .on('error', (e) => console.warn('[twinframe] live mirror:', e.message)).listen(livePort(), '127.0.0.1')
}

async function handle(req, res) {
  {
    if (!S.target) { res.statusCode = 404; return res.end('No live site yet') }
    try {
      if (S.editedHtml && req.url === S.mainPath) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        return res.end(withJump(S.editedHtml))
      }
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))) })
      // safeFetch re-checks the address every time (its DNS could change to a private one later)
      const up = await safeFetch(S.target + req.url, { method: req.method, body, redirect: 'manual', headers: { 'User-Agent': UA, Accept: req.headers.accept || '*/*', 'Content-Type': req.headers['content-type'] || '' } })
      res.statusCode = up.status
      for (const [k, v] of up.headers) {
        // drop headers that would block the page from showing inside our preview, or that no longer fit
        if (['content-encoding', 'content-length', 'transfer-encoding', 'x-frame-options', 'content-security-policy', 'strict-transport-security', 'set-cookie'].includes(k)) continue
        if (k === 'location') { res.setHeader(k, v.replace(S.target, livePublic())); continue }
        res.setHeader(k, v)
      }
      const buf = Buffer.from(await up.arrayBuffer())
      if (req.url === S.mainPath && S.scrollY > 0) return res.end(withJump(buf.toString('utf8')))
      res.end(buf)
    } catch (err) {
      res.statusCode = 502
      res.end('Mirror error: ' + err.message)
    }
  }
}
