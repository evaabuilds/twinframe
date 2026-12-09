// Renders the AI's HTML in the robot browser, takes a screenshot of it,
// and compares it with the original screenshot -> a match score from 0 to 100.
import puppeteer from 'puppeteer'
import { guardPage } from './netguard.js'
import { openTab, photo } from './robottab.js'

let browserPromise = null // keep one robot browser open, starting Chrome every time is slow
function getBrowser() {
  if (!browserPromise) browserPromise = puppeteer.launch({ headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', ...(process.env.TF_CHROME_NO_SANDBOX ? ['--no-sandbox', '--disable-setuid-sandbox'] : [])] })
  return browserPromise
}

export async function renderAndScore({ html, imageBase64, mimeType }) {
  const browser = await getBrowser()
  const page = await openTab(browser)
  await guardPage(page) // the AI's HTML may load files: never from private / local addresses
  try {
    await page.setViewport({ width: 1280, height: 800 })
    await page.setContent(html, { waitUntil: 'networkidle0', timeout: 20000 }).catch(() => {})
    await new Promise((r) => setTimeout(r, 1500)) // fonts, Tailwind and 3D need a moment
    const renderedBase64 = await photo(page, { type: 'jpeg', quality: 80, encoding: 'base64' })

    // Compare the two pictures inside a blank page using a canvas.
    await page.setContent('<canvas></canvas>')
    const result = await page.evaluate(async (a, b) => {
      const load = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('Could not read an image')); i.src = src })
      const [imgA, imgB] = await Promise.all([load(a), load(b)])
      const W = 320, H = 200
      const c = document.querySelector('canvas'); c.width = W; c.height = H
      const g = c.getContext('2d', { willReadFrequently: true })
      // the original may be taller than one screen: compare only its first 1280x800 part
      const pixels = (img) => {
        g.clearRect(0, 0, W, H)
        g.drawImage(img, 0, 0, img.width, Math.min(img.height, img.width * 0.625), 0, 0, W, H)
        return g.getImageData(0, 0, W, H).data
      }
      const pa = pixels(imgA), pb = pixels(imgB)

      // 1) COLOUR: how close are the colours, pixel by pixel?
      let diff = 0
      for (let i = 0; i < pa.length; i += 4) diff += Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2])
      const colour = 1 - diff / (W * H * 3 * 255)

      // 2) SHAPE: where are the edges (text, buttons, borders)? Do they sit in the same places?
      const edges = (px) => {
        const lum = new Float32Array(W * H)
        for (let i = 0; i < W * H; i++) lum[i] = 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]
        const e = new Uint8Array(W * H)
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const i = y * W + x
          if (Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + W] - lum[i - W]) > 40) e[i] = 1
        }
        return e
      }
      const near = (e, x, y) => { // is there an edge within 2 pixels? (small shifts are forgiven)
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && e[yy * W + xx]) return true
        }
        return false
      }
      const ea = edges(pa), eb = edges(pb)
      let hitA = 0, totA = 0, hitB = 0, totB = 0
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (ea[y * W + x]) { totA++; if (near(eb, x, y)) hitA++ }
        if (eb[y * W + x]) { totB++; if (near(ea, x, y)) hitB++ }
      }
      const recall = totA ? hitA / totA : 1, precision = totB ? hitB / totB : 1
      const shape = recall + precision ? (2 * recall * precision) / (recall + precision) : 0

      return { score: Math.round(100 * (0.35 * colour + 0.65 * shape)), colour: Math.round(100 * colour), shape: Math.round(100 * shape) }
    }, `data:${mimeType};base64,${imageBase64}`, `data:image/jpeg;base64,${renderedBase64}`)

    return { ...result, renderedBase64 }
  } finally {
    await page.close()
  }
}
