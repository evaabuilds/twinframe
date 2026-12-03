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
        layout: (() => {
          // A "map" of what is visible in the first screen: where each piece is, its colours and text size.
          const out = []
          const rgb = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m || (m[3] !== undefined && +m[3] === 0)) return null; return '#' + m.slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('') }
          for (const el of document.querySelectorAll('body *')) {
            if (out.length >= 45) break
            const r = el.getBoundingClientRect()
            if (r.width < 8 || r.height < 8 || r.top > 800 || r.bottom < 0 || r.left > 1280) continue
            const cs = getComputedStyle(el)
            if (cs.visibility === 'hidden' || +cs.opacity === 0 || cs.display === 'none') continue
            const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim()
            const bg = rgb(cs.backgroundColor)
            const isImg = el.tagName === 'IMG' || el.tagName === 'svg' || el.tagName === 'CANVAS' || el.tagName === 'VIDEO'
            const isBox = bg && r.width * r.height > 2500
            const isBtn = ['BUTTON', 'A', 'INPUT'].includes(el.tagName)
            if (!own && !(isImg && r.width > 60)) continue // only text and bigger pictures: short and clear for the AI
            const bits = [`${el.tagName.toLowerCase()} @(${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`]
            if (own) bits.push(`text="${own.slice(0, 80)}"`, `color=${rgb(cs.color)}`, `size=${cs.fontSize}`, `weight=${cs.fontWeight}`)
            if (bg) bits.push(`bg=${bg}`)
            if (parseFloat(cs.borderRadius) > 0) bits.push(`radius=${cs.borderRadius}`)
            if (cs.borderStyle !== 'none' && parseFloat(cs.borderWidth) > 0) bits.push(`border=${cs.borderWidth} ${rgb(cs.borderColor)}`)
            if (el.tagName === 'IMG' && el.currentSrc) bits.push(`src=${el.currentSrc.slice(0, 160)}`)
            if (el.tagName === 'INPUT' && el.placeholder) bits.push(`placeholder="${el.placeholder}"`)
            out.push(bits.join(' '))
          }
          return out
        })(),
        pageBg: getComputedStyle(document.body).backgroundColor,
      }
    }, LIBRARIES.map((l) => ({ name: l.name, test: l.test.source, global: l.global })))

    const snapshotHtml = await takeSnapshot(page)
    return { imageBase64: shot, mimeType: 'image/jpeg', facts, snapshotHtml }
  } finally {
    await browser.close()
  }
}

// EXACT SNAPSHOT: save the page's real, already-drawn HTML (like the browser's "Save page as"),
// made safe and self-contained enough to show and edit:
//  - scripts removed (they often break outside their own website, and we don't want to run unknown code)
//  - a <base> tag so images, fonts and CSS still load from the original site
//  - <canvas> 3D can't be saved as code, so we freeze each canvas as a picture
async function takeSnapshot(page) {
  return page.evaluate(() => {
    // freeze canvases (3D / animations) into images before we copy the page
    for (const c of document.querySelectorAll('canvas')) {
      try {
        const img = document.createElement('img')
        img.src = c.toDataURL('image/png')
        img.style.cssText = getComputedStyle(c).cssText || ''
        img.style.width = c.clientWidth + 'px'
        img.style.height = c.clientHeight + 'px'
        c.replaceWith(img)
      } catch { /* some canvases refuse to be copied, leave them */ }
    }
    const doc = document.documentElement.cloneNode(true)
    doc.querySelectorAll('script, noscript, link[rel=preload], link[rel=modulepreload], link[rel=prefetch]').forEach((e) => e.remove())
    // remove inline event handlers like onclick="..."
    doc.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((a) => { if (/^on/i.test(a.name)) el.removeAttribute(a.name) }))
    // make every link and picture address complete (https://site.com/img.png instead of /img.png)
    for (const [sel, attr] of [['img', 'src'], ['source', 'srcset'], ['img', 'srcset'], ['link', 'href'], ['a', 'href'], ['video', 'poster']]) {
      doc.querySelectorAll(`${sel}[${attr}]`).forEach((el) => {
        const v = el.getAttribute(attr)
        if (attr === 'srcset') el.setAttribute(attr, v.split(',').map((part) => { const [u, ...rest] = part.trim().split(/\s+/); try { return [new URL(u, location.href).href, ...rest].join(' ') } catch { return part } }).join(', '))
        else { try { el.setAttribute(attr, new URL(v, location.href).href) } catch { /* keep as is */ } }
      })
    }
    const head = doc.querySelector('head')
    const base = document.createElement('base')
    base.href = location.href
    head.prepend(base)
    return '<!DOCTYPE html>\n' + doc.outerHTML
  })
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
  if (f.pageBg) lines.push(`Page background: ${f.pageBg}`)
  // Tested 2026-12-03: the measured layout list made the free 'lite' AI models score LOWER (too much to read),
  // so we keep it out of the prompt for now. f.layout is still collected for a future, smarter model.
  // if (f.layout?.length) lines.push(`Exact layout of the first screen (x,y width x height in px, measured at 1280x800). Follow these positions, sizes, colours and texts closely:\n${f.layout.join('\n')}`)
  return lines.join('\n')
}
