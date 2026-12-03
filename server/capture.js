// Opens a website in a hidden "robot" Chrome (Puppeteer), takes a screenshot,
// and notes what technology the page uses (3D, animation libraries, fonts, text).
import puppeteer from 'puppeteer'

// Known libraries we can recognise from script names or global variables.
const LIBRARIES = [
  { name: 'three.js (3D)', test: /three(\.module)?(\.min)?\.js|\/three@/i, global: 'THREE' },
  { name: 'GSAP (animations)', test: /gsap|ScrollTrigger/i, global: 'gsap' },
  { name: 'Spline (3D scenes)', test: /spline/i },
  { name: 'Lottie (vector animations)', test: /lottie|bodymovin/i, global: 'lottie' },
  { name: 'Lenis (smooth scroll)', test: /lenis/i },
  { name: 'Framer Motion', test: /framer-motion|framer\.com/i },
  { name: 'Babylon.js (3D)', test: /babylon/i, global: 'BABYLON' },
  { name: 'Swiper (sliders)', test: /swiper/i, global: 'Swiper' },
]

export async function captureUrl(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Please give a full link starting with http:// or https://')
  const browser = await puppeteer.launch({ headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 45000 }).catch(() => {}) // slow sites: use what loaded
    await new Promise((r) => setTimeout(r, 2500)) // let animations and 3D scenes draw

    const shot = await page.screenshot({ type: 'jpeg', quality: 85, encoding: 'base64' })

    // Look inside the page (this function runs in the website itself).
    const facts = await page.evaluate((libs) => {
      const scripts = [...document.scripts].map((s) => s.src).filter(Boolean)
      const found = libs.filter((l) => scripts.some((s) => new RegExp(l.test, 'i').test(s)) || (l.global && window[l.global]))
      const canvases = [...document.querySelectorAll('canvas')]
      // A big canvas almost always means 3D (WebGL/WebGPU) or animated graphics.
      const webgl = canvases.some((c) => c.clientWidth > 300 && c.clientHeight > 200)
      const pick = (sel, n) => [...document.querySelectorAll(sel)].map((e) => e.innerText.trim()).filter(Boolean).slice(0, n)
      return {
        title: document.title,
        libraries: found.map((l) => l.name),
        canvasCount: canvases.length,
        webgl,
        videos: document.querySelectorAll('video').length,
        fonts: [...new Set([...document.querySelectorAll('h1,h2,p,a,button')].slice(0, 40).map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '')))].slice(0, 4),
        headings: pick('h1,h2,h3', 12),
        buttons: pick('button,a[role=button],.btn,[class*=button]', 10),
        links: pick('nav a', 12),
      }
    }, LIBRARIES.map((l) => ({ name: l.name, test: l.test.source, global: l.global })))

    return { imageBase64: shot, mimeType: 'image/jpeg', facts }
  } finally {
    await browser.close()
  }
}

// Turn the facts into plain sentences for the AI.
export function describeFacts(f) {
  const lines = [`Page title: ${f.title}`]
  if (f.libraries.length) lines.push(`It uses: ${f.libraries.join(', ')}.`)
  if (f.webgl || f.canvasCount) lines.push(`It has ${f.canvasCount} canvas element(s)${f.webgl ? ' with big 3D/animated graphics (WebGL)' : ''}.`)
  if (f.videos) lines.push(`It has ${f.videos} video(s).`)
  if (f.fonts.length) lines.push(`Fonts: ${f.fonts.join(', ')}.`)
  if (f.headings.length) lines.push(`Headings: ${f.headings.join(' | ')}`)
  if (f.links.length) lines.push(`Menu links: ${f.links.join(' | ')}`)
  if (f.buttons.length) lines.push(`Buttons: ${f.buttons.join(' | ')}`)
  return lines.join('\n')
}
