// LIVE MODE: a small "mirror" server on its own port (5174).
// When the preview asks http://localhost:5174/some/page, we fetch https://real-site.com/some/page
// and pass it on. To the website's own code it looks like it runs on its normal paths,
// so its JavaScript, 3D models and animations load and keep working.
// The main page's HTML can be replaced with your edited version, so your edits show live.
import http from 'node:http'

// Kept on globalThis so it survives when Vite reloads this file (the server keeps running).
const S = (globalThis.__twinframeLive ??= { target: null, mainPath: '/', editedHtml: null, started: false })
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36'

export const LIVE_PORT = 5174

export function setLiveSite(url) {
  const u = new URL(url)
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http/https links')
  S.target = u.origin
  S.mainPath = u.pathname + u.search
  S.editedHtml = null
  return `http://localhost:${LIVE_PORT}${S.mainPath}`
}
export function setLiveHtml(html) { S.editedHtml = html }
export async function getLiveHtml() {
  if (S.editedHtml) return S.editedHtml
  const r = await fetch(S.target + S.mainPath, { headers: { 'User-Agent': UA } })
  return r.text()
}

export function startLiveServer() {
  if (S.started) return
  S.started = true
  http.createServer(async (req, res) => {
    if (!S.target) { res.statusCode = 404; return res.end('No live site yet') }
    try {
      if (S.editedHtml && req.url === S.mainPath) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        return res.end(S.editedHtml)
      }
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))) })
      const up = await fetch(S.target + req.url, { method: req.method, body, redirect: 'manual', headers: { 'User-Agent': UA, Accept: req.headers.accept || '*/*', 'Content-Type': req.headers['content-type'] || '' } })
      res.statusCode = up.status
      for (const [k, v] of up.headers) {
        // drop headers that would block the page from showing inside our preview, or that no longer fit
        if (['content-encoding', 'content-length', 'transfer-encoding', 'x-frame-options', 'content-security-policy', 'strict-transport-security', 'set-cookie'].includes(k)) continue
        if (k === 'location') { res.setHeader(k, v.replace(S.target, `http://localhost:${LIVE_PORT}`)); continue }
        res.setHeader(k, v)
      }
      res.end(Buffer.from(await up.arrayBuffer()))
    } catch (err) {
      res.statusCode = 502
      res.end('Mirror error: ' + err.message)
    }
  }).on('error', (e) => console.warn('[twinframe] live mirror:', e.message)).listen(LIVE_PORT, '127.0.0.1')
}
