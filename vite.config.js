import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { generateFromScreenshot } from './server/gemini.js'
import { captureUrl, describeFacts } from './server/capture.js'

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

      server.middlewares.use('/api/generate', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
        let body = ''
        for await (const chunk of req) body += chunk
        res.setHeader('Content-Type', 'application/json')
        try {
          if (!apiKey) throw new Error('GEMINI_API_KEY is missing in .env.local')
          const result = await generateFromScreenshot(JSON.parse(body), apiKey)
          res.end(JSON.stringify(result))
        } catch (err) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: err.message }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '') // reads .env.local (without the VITE_ prefix rule)
  return { plugins: [react(), twinframeApi(env.GEMINI_API_KEY)] }
})
