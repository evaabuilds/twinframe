// LIVE PACKAGE: a .zip that runs the cloned website on YOUR PC with everything moving.
//
// Why a small server is needed:
// If you just double-click an .html file, the browser opens it as file:///C:/... .
// Websites with 3D load their models, videos and data from their own server, and browsers
// BLOCK that for file:/// pages (security rule called CORS). So the 3D stays empty.
// The fix: a tiny local server (server.cjs) that gives the browser index.html (your code)
// and fetches every other file from the original website for it. Then the page thinks it is
// "at home" and everything works, just like Twinframe's Live preview.
import { strToU8, zipSync } from 'fflate'

const SERVER = (site, main, port) => `// Twinframe live package. Start: double-click start.bat (or run: node server.cjs)
// Then open http://localhost:${port}${main}
// index.html = YOUR code (edit it!). Every other file is fetched from ${site} for you.
const http = require('http')
const fs = require('fs')
const path = require('path')

const SITE = '${site}'
const MAIN = '${main}'
const PORT = ${port}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36'
// headers that would block the page or no longer match after we pass the file on
const DROP = ['content-encoding', 'content-length', 'transfer-encoding', 'x-frame-options',
  'content-security-policy', 'strict-transport-security', 'set-cookie']

http.createServer(async (req, res) => {
  try {
    if (req.url === MAIN) { // the main page = your own file
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')))
    }
    if (req.url === '/') { res.writeHead(302, { Location: MAIN }); return res.end() }
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined
      : await new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))) })
    const up = await fetch(SITE + req.url, { method: req.method, body, redirect: 'manual',
      headers: { 'User-Agent': UA, Accept: req.headers.accept || '*/*', 'Content-Type': req.headers['content-type'] || '' } })
    res.statusCode = up.status
    for (const [k, v] of up.headers) {
      if (DROP.includes(k)) continue
      res.setHeader(k, k === 'location' ? v.replace(SITE, '') : v)
    }
    res.end(Buffer.from(await up.arrayBuffer()))
  } catch (err) {
    res.statusCode = 502
    res.end('Could not reach ' + SITE + ' (is the internet on?) ' + err.message)
  }
}).listen(PORT, () => console.log('Running! Open http://localhost:' + PORT + MAIN + '   (close this window to stop)'))
`

const START = (main, port) => [
  '@echo off',
  'echo Starting the live copy... (keep this window open)',
  'start "" /b node server.cjs',
  'timeout /t 2 >nul',
  `start "" http://localhost:${port}${main}`,
  'pause >nul',
].join('\r\n')

const README = (site, main, port) => [
  'Twinframe LIVE package',
  '',
  '1. Unzip this folder.',
  '2. Double-click start.bat  (needs Node.js, which you already have).',
  `3. Your browser opens http://localhost:${port}${main}  with everything moving.`,
  '',
  'index.html is YOUR code. Change it, save, refresh the browser.',
  `Pictures, 3D models and scripts still come from ${site}, so you need internet.`,
  'For learning / your own sites only. Do not publish copies of other people\'s websites.',
].join('\r\n')

// Build the zip in the browser and download it.
export function downloadLivePackage(html, pageUrl) {
  const u = new URL(pageUrl)
  const site = u.origin, main = u.pathname + u.search, port = 8080
  const zip = zipSync({
    'index.html': strToU8(html),
    'server.cjs': strToU8(SERVER(site, main, port)),
    'start.bat': strToU8(START(main, port)),
    'README.txt': strToU8(README(site, main, port)),
  })
  const name = u.hostname.replace(/^www\./, '') + '-live.zip'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }))
  a.download = name
  a.click()
  return name
}
