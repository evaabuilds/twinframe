import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { generateFromScreenshot, improveCode } from './server/gemini.js'
import { renderAndScore } from './server/score.js'
import { captureUrl, describeFacts, withBackdrop, captureScreens, getBrowser, snapshotRange, snapshotPage, findPages, snapshotSite } from './server/capture.js'
import { zipSync, strToU8 } from 'fflate'
import { startLiveServer, setLiveSite, setLiveHtml, getLiveHtml } from './server/live.js'

// A tiny "backend" living inside the dev server.
// The browser sends the screenshot to /api/generate, this code adds the secret key
// and asks Gemini, then sends the HTML back. The key stays on your PC, never in the page.
function twinframeApi(apiKey) {
  return {
    name: 'twinframe-api',
    configureServer(server) {
      // Website link -> robot browser opens it -> screenshot + what tech it uses
      server.middlewares.use('/api/capture', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
        let body = ''
        for await (const chunk of req) body += chunk
        res.setHeader('Content-Type', 'application/json')
        try {
          const { url } = JSON.parse(body)
          const result = await captureUrl(url)
          res.end(JSON.stringify({ ...result, pageInfo: describeFacts(result.facts) }))
        } catch (err) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: err.message }))
        }
      })

      // One helper for all our JSON routes: read the body, run the job, send back JSON (or the error).
      const route = (path, job) =>
        server.middlewares.use(path, async (req, res) => {
          if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
          let body = ''
          for await (const chunk of req) body += chunk
          res.setHeader('Content-Type', 'application/json')
          try {
            res.end(JSON.stringify(await job(JSON.parse(body))))
          } catch (err) {
            res.statusCode = 500
            res.end(JSON.stringify({ error: err.message }))
          }
        })
      const needKey = () => { if (!apiKey) throw new Error('GEMINI_API_KEY is missing in .env.local') }

      route('/api/generate', (input) => { needKey(); return generateFromScreenshot(input, apiKey) })
      route('/api/improve', (input) => { needKey(); return improveCode(input, apiKey) })
      route('/api/score', (input) => renderAndScore(input))

      // LIVE clone: point the mirror (port 5174) at the website, send back its address + HTML
      startLiveServer()
      route('/api/live', async ({ url, scrollY }) => { const liveUrl = await setLiveSite(url, scrollY); return { liveUrl, html: await getLiveHtml() } })
      // SECTIONS: photos of every screen of a long page, and a snapshot of just the part you pick
      route('/api/screens', ({ url }) => captureScreens(url))
      // STREAM: same job, but every screen is sent the moment it is ready (one JSON per line),
      // so the photos appear one by one instead of all at the end.
      server.middlewares.use('/api/screens-stream', async (req, res) => {
        let body = ''
        for await (const chunk of req) body += chunk
        res.setHeader('Content-Type', 'application/x-ndjson')
        const send = (obj) => res.write(JSON.stringify(obj) + '\n')
        try {
          const { height } = await captureScreens(JSON.parse(body).url, (screen) => send({ screen }))
          send({ done: true, height })
        } catch (err) { send({ error: err.message }) }
        res.end()
      })
      getBrowser() // start the robot browser now, so the first click doesn't have to wait for it
      route('/api/snapshot-range', ({ url, y0, y1 }) => snapshotRange(url, y0, y1))
      // PAGE: the whole page top to bottom.  WEBSITE: list its pages, then zip the ones you tick.
      route('/api/snapshot-page', async ({ url }) => {
        const { backdrop, ...snap } = await snapshotPage(url)
        // if some 3D picture got lost, try with the "backdrop" photo behind the page and keep the better one
        const target = { imageBase64: snap.imageBase64, mimeType: snap.mimeType }
        const plain = await renderAndScore({ html: snap.snapshotHtml, ...target })
        snap.score = plain.score // send the score too, so the page doesn't have to check again
        if (plain.score < 92 && backdrop) {
          const html2 = withBackdrop(snap.snapshotHtml, backdrop, '#000')
          const second = await renderAndScore({ html: html2, ...target })
          if (second.score > plain.score) { snap.snapshotHtml = html2; snap.score = second.score }
        }
        return snap
      })
      route('/api/pages', ({ url }) => findPages(url))
      route('/api/site-zip', async ({ urls }) => {
        if (!Array.isArray(urls) || !urls.length) throw new Error('Tick at least one page')
        const files = await snapshotSite(urls.slice(0, 20))
        const readme = [
          'Made with Twinframe.',
          'Open index.html (or any .html file) in your browser.',
          'Pictures, fonts and styles still load from the original website, so you need internet.',
        ].join('\n')
        const zip = zipSync({ ...Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])), 'README.txt': strToU8(readme) })
        return { zipBase64: Buffer.from(zip).toString('base64'), files: Object.keys(files) }
      })
      route('/api/live-html', ({ html }) => { setLiveHtml(html); return { ok: true } })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '') // reads .env.local (without the VITE_ prefix rule)
  if (env.MIMO_API_KEY) process.env.MIMO_API_KEY = env.MIMO_API_KEY // optional paid model, see server/gemini.js
  // server settings (TF_...) from .env.local, so the same code runs on your PC and on a VPS
  for (const [k, v] of Object.entries(env)) if (k.startsWith('TF_')) process.env[k] = v
  return {
    plugins: [react(), twinframeApi(env.GEMINI_API_KEY)],
    server: {
      port: +env.TF_PORT || 5173, // TF_PORT: which port the app uses
      strictPort: true, // if that port is busy, stop with an error instead of silently taking another one
      host: env.TF_HOST || 'localhost', // TF_HOST=127.0.0.1 on a VPS (Nginx in front)
      allowedHosts: env.TF_ALLOWED_HOSTS ? env.TF_ALLOWED_HOSTS.split(',') : undefined, // your domain / IP
    },
  }
})
