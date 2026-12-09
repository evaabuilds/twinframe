// Opens a website in a hidden "robot" Chrome (Puppeteer), takes a screenshot,
// and notes what technology the page uses (3D, animation libraries, fonts, text).
import puppeteer from 'puppeteer'
import { assertPublicUrl, guardPage, BLOCKED_MESSAGE } from './netguard.js'
import { openTab, photo } from './robottab.js'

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
  { name: 'Next.js (React framework)', test: /\/_next\//i, global: '__NEXT_DATA__' },
  { name: 'Nuxt (Vue framework)', test: /\/_nuxt\//i, global: '__NUXT__' },
  { name: 'WordPress', test: /\/wp-content\//i },
  { name: 'Webflow', test: /webflow/i, global: 'Webflow' },
]

export async function captureUrl(url) {
  const { browser, page } = await openPage(url)
  try {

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

    // SPEED: opening only needs a photo + facts. The snapshot is made later, when you press Clone.
    const shot = await photo(page, { type: 'jpeg', quality: 85, encoding: 'base64' })
    // SPEED: don't close this tab yet. The next job for the same link (usually "all screens")
    // can reuse it, so the website doesn't have to load a second time.
    keepSpare(url, page)
    return { imageBase64: shot, mimeType: 'image/jpeg', facts }
  } catch (err) {
    await browser.close()
    throw err
  }
}

// A "spare" tab = an already-loaded website tab we keep for 2 minutes in case we need it again.
function keepSpare(url, page) {
  const g = globalThis
  g.__tfSpare?.page.close().catch(() => {})
  const spare = { url, page }
  g.__tfSpare = spare
  setTimeout(() => { if (g.__tfSpare === spare) { g.__tfSpare = null; page.close().catch(() => {}) } }, 60000)
}
function takeSpare(url) {
  const spare = globalThis.__tfSpare
  if (!spare || spare.url !== url || spare.page.isClosed()) return null
  globalThis.__tfSpare = null
  return spare.page
}

// EXACT SNAPSHOT: save the page's real, already-drawn HTML (like the browser's "Save page as"),
// made safe and self-contained enough to show and edit:
//  - scripts removed (they often break outside their own website, and we don't want to run unknown code)
//  - a <base> tag so images, fonts and CSS still load from the original site
//  - <canvas> 3D can't be saved as code, so we freeze each canvas as a picture
async function takeSnapshot(page, range = null) {
  // 3D (WebGL) canvases usually give a BLANK picture with toDataURL(), because the browser
  // clears them after drawing. So we photograph each visible canvas straight off the screen instead.
  const boxes = await page.evaluate(() => [...document.querySelectorAll('canvas')].map((c, i) => {
    c.dataset.tfIndex = i
    const r = c.getBoundingClientRect()
    return { i, x: Math.max(0, r.left) + scrollX, y: Math.max(0, r.top) + scrollY, /* screenshot clips count from the top of the whole page */ w: Math.min(r.width, innerWidth - Math.max(0, r.left)), h: Math.min(r.height, innerHeight - Math.max(0, r.top)) }
  }).filter((b) => b.w > 20 && b.h > 20))
  const photos = {}
  if (boxes.length) {
    // hide everything except the canvases for a moment, so text on top of the 3D is not baked into the photo
    await page.addStyleTag({ content: 'body *{visibility:hidden!important} canvas{visibility:visible!important} html,body{background:transparent!important}' }).then((h) => h.evaluate((el) => el.id = 'tf-hide'))
    for (const b of boxes) {
      try { photos[b.i] = await photo(page, { type: 'png', encoding: 'base64', omitBackground: true, clip: { x: b.x, y: b.y, width: b.w, height: b.h } }) } catch { /* skip */ }
    }
    await page.evaluate(() => document.getElementById('tf-hide')?.remove())
  }
  return page.evaluate((photos, range) => {
    // SECTIONS: if you picked only part of the page, mark every block that sits completely
    // outside that part, so we can cut it out. Fixed/sticky things (menus, 3D backgrounds) always stay.
    if (range) {
      const walk = (el) => {
        for (const ch of [...el.children]) {
          const cs = getComputedStyle(ch)
          if (cs.position === 'fixed' || cs.position === 'sticky') continue
          const r = ch.getBoundingClientRect()
          const top = r.top + scrollY, bottom = r.bottom + scrollY
          if (r.height > 0 && (bottom <= range.y0 || top >= range.y1)) ch.setAttribute('data-tf-cut', '')
          else walk(ch)
        }
      }
      walk(document.body)
    }
    // freeze canvases (3D / animations) into images before we copy the page
    for (const c of document.querySelectorAll('canvas')) {
      try {
        const cs = getComputedStyle(c)
        const img = document.createElement('img')
        img.src = photos[c.dataset.tfIndex] ? 'data:image/png;base64,' + photos[c.dataset.tfIndex] : c.toDataURL('image/png')
        img.className = c.className
        for (const k of ['position', 'top', 'left', 'right', 'bottom', 'zIndex', 'transform', 'pointerEvents', 'display', 'inset']) img.style[k] = cs[k]
        // a full-screen canvas should stay full-screen, even if the preview window is taller
        img.style.width = c.clientWidth >= innerWidth - 2 ? '100vw' : c.clientWidth + 'px'
        img.style.height = c.clientHeight >= innerHeight - 2 ? '100vh' : c.clientHeight + 'px'
        img.style.objectFit = 'cover'
        c.replaceWith(img)
      } catch { /* some canvases refuse to be copied, leave them */ }
    }
    const doc = document.documentElement.cloneNode(true)
    doc.querySelectorAll('[data-tf-cut]').forEach((e) => e.remove())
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
  }, photos, range)
}

// Scroll down slowly (like a person), so scroll animations and lazy pictures wake up on the way.
async function scrollSlowly(page, y) {
  await page.evaluate(async (target) => {
    while (Math.abs(scrollY - target) > 5) {
      const before = scrollY
      scrollBy(0, Math.sign(target - scrollY) * Math.min(700, Math.abs(target - scrollY)))
      await new Promise((r) => setTimeout(r, 80))
      if (scrollY === before) break // reached the end of the page
    }
  }, y)
}

// SPEED: we keep ONE robot browser running and only open/close tabs.
// Starting Chrome takes 1-2 seconds every time, so this saves that on every click.
export function getBrowser() {
  const g = globalThis
  if (!g.__tfRobot) {
    g.__tfRobot = puppeteer.launch({
      headless: true,
      // several tabs work at the same time, so tell Chrome NOT to slow down the tabs that are "in the back"
      args: ['--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
        // on a Linux server that runs as root, Chrome needs this (set TF_CHROME_NO_SANDBOX=1)
        ...(process.env.TF_CHROME_NO_SANDBOX ? ['--no-sandbox', '--disable-setuid-sandbox'] : [])],
    })
    g.__tfRobot.then((b) => b.on('disconnected', () => { g.__tfRobot = null }))
  }
  return g.__tfRobot
}

// Turns Chrome's error codes (net::ERR_...) into words a person understands.
// Returns null when the error is not a clear "could not open" (for example a page that quickly
// redirects itself gives ERR_ABORTED but still works): then we carry on, like before.
export function openError(message = '') {
  const code = (String(message).match(/net::(ERR_[A-Z_]+)/) || [])[1] || ''
  if (code === 'ERR_NAME_NOT_RESOLVED') return "Twinframe couldn't find this website. Please check the link for typos."
  if (code === 'ERR_BLOCKED_BY_CLIENT') return BLOCKED_MESSAGE // our network guard stopped it (e.g. a redirect to a private address)
  if (/^ERR_(CERT|SSL)/.test(code)) return "This website's security certificate is not valid, so Twinframe can't open it safely."
  if (/^ERR_(CONNECTION|TIMED_OUT|ADDRESS_UNREACHABLE|EMPTY_RESPONSE)/.test(code)) return "This website didn't answer. It may be down right now, please try again later."
  return null
}

// SPEED: we don't wait for "every last file" anymore. We wait until the page is usable,
// then at most 6 seconds for the network to go quiet, then a short moment for 3D to draw.
async function openPage(url) {
  await assertPublicUrl(url) // never open a private / local address (see netguard.js)
  const ready = takeSpare(url)
  if (ready) { // already loaded! just go back to the top first
    await scrollSlowly(ready, 0)
    await new Promise((r) => setTimeout(r, 600))
    return { page: ready, browser: { close: () => ready.close().catch(() => {}) } }
  }
  const page = await openTab(await getBrowser())
  await guardPage(page) // every file the page loads is checked too, not only the first link
  // Some sites have a strict security rule (CSP) that blocks extra <style> tags.
  // We add our own helper styles while copying, so we ask the robot browser to ignore that rule.
  await page.setBypassCSP(true)
  await page.setViewport({ width: 1280, height: 800 })
  // A slow site (timeout) is still usable, so we go on. But if the site could not be opened at all
  // (name not found, server down, ...), Chrome shows its own error page: stop with a clear message
  // instead of "cloning" Chrome's error page.
  const failed = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).then(() => null, (err) => err)
  const reason = failed && failed.name !== 'TimeoutError' && openError(failed.message)
  if (reason) {
    await page.close().catch(() => {})
    throw new Error(reason)
  }
  await page.waitForNetworkIdle({ idleTime: 500, timeout: 6000 }).catch(() => {})
  await waitForIntro(page)
  return { page, browser: { close: () => page.close().catch(() => {}) } } // "closing" now only closes the tab
}

// Many fancy sites play an intro ("loading…", text sliding in) and block scrolling while it plays.
// We wait until scrolling works again (max ~7s), then 1.5s more so the reveal animation can finish.
// Without this, the photo showed a half-loaded page.
async function waitForIntro(page) {
  for (let i = 0; i < 14; i++) {
    const free = await page.evaluate(() => {
      if (document.documentElement.scrollHeight <= innerHeight + 50) return true // short page: nothing to test
      const y = scrollY
      scrollTo(0, y + 150)
      const moved = scrollY !== y
      scrollTo(0, y)
      return moved
    }).catch(() => true)
    if (free) break
    await new Promise((r) => setTimeout(r, 500))
  }
  // A loading screen has (almost) no readable text. Wait (max ~10s) until real text is visible.
  // On a busy PC the intro takes longer, so the scroll test alone was not enough.
  for (let i = 0; i < 20; i++) {
    const chars = await page.evaluate(() => {
      let n = 0
      for (const e of document.querySelectorAll('h1,h2,h3,h4,p,a,span,li,button')) {
        const own = [...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim()
        if (!own) continue
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
        if (r.bottom < 0 || r.top > innerHeight || r.width < 2 || cs.visibility === 'hidden' || +cs.opacity < 0.1) continue
        // is the text really on top? A loading screen often COVERS the page that is already there.
        const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2))
        const top = document.elementFromPoint(x, y)
        if (!top || !(e.contains(top) || top.contains(e))) continue
        n += own.length
      }
      return n
    }).catch(() => 999)
    if (chars >= 40) break
    await new Promise((r) => setTimeout(r, 500))
  }
  await new Promise((r) => setTimeout(r, 1500))
}

// SECTIONS step 1: walk down the whole page one screen at a time and take a small photo of each screen,
// so you can see the long page in pieces and choose which part you want.
export async function captureScreens(url, onScreen = () => {}) {
  const { browser, page } = await openPage(url)
  try {
    const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight)
    // some sites show a "loading…" screen first and only then become long. Wait (max 6s) for that.
    for (let i = 0; i < 12 && (await pageHeight()) < 1000; i++) await new Promise((r) => setTimeout(r, 500))
    // if scrolling is still locked by an intro animation, wait for it to end (max ~6s) so Screen 1 isn't a loader
    for (let i = 0; i < 10; i++) {
      if (await page.evaluate(() => { scrollTo(0, 200); const ok = scrollY > 0; scrollTo(0, 0); return ok })) break
      await new Promise((r) => setTimeout(r, 600))
    }
    let height = await pageHeight()
    const screens = []
    for (let y = 0; screens.length < 16; y += 800) {
      height = Math.max(height, await pageHeight()) // pages can grow while we scroll
      if (y >= height) break
      await scrollSlowly(page, y)
      await new Promise((r) => setTimeout(r, 300))
      let realY = await page.evaluate(() => scrollY)
      // some sites lock scrolling while their intro "loading" animation plays. Keep trying for ~6s.
      for (let i = 0; i < 10 && screens.length && realY === screens[screens.length - 1].y; i++) {
        await new Promise((r) => setTimeout(r, 600))
        await scrollSlowly(page, y)
        realY = await page.evaluate(() => scrollY)
      }
      if (screens.length && realY === screens[screens.length - 1].y) break
      const title = await page.evaluate(() => {
        // the biggest visible text on this screen is usually its title
        let best = null, size = 0
        for (const e of document.querySelectorAll('h1,h2,h3,h4,p,span,div')) {
          const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim()
          if (own.length < 3) continue
          const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
          if (r.bottom < 0 || r.top > innerHeight || r.width < 20 || r.height < 10 || cs.visibility === 'hidden' || +cs.opacity === 0) continue
          // skip menus/footers that stay fixed on every screen
          let fixed = false
          for (let x = e; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).position === 'fixed') { fixed = true; break }
          if (fixed && e.closest('header, footer, nav, a, button')) continue // menus and footers repeat on every screen
          const fs = parseFloat(cs.fontSize) * (fixed ? 0.9 : 1) // prefer normal text a little
          if (fs > size) { size = fs; best = e }
        }
        const h = best && (best.closest('h1,h2,h3') || best)
        return h ? h.innerText.replace(/\s+/g, ' ').trim().slice(0, 50) : ''
      })
      const imageBase64 = await photo(page, { type: 'jpeg', quality: 60, encoding: 'base64' })
      // total = our best guess of how many screens this page has, so the page can show a % bar
      screens.push({ y: realY, title, imageBase64, total: Math.max(screens.length + 1, Math.min(16, Math.ceil(height / 800))) })
      onScreen(screens[screens.length - 1]) // send this screen to the page right away (don't wait for all)
    }
    // SPEED: this tab has now scrolled the whole page (all lazy pictures loaded). Keep it, so
    // "Clone page" can reuse it instead of loading and scrolling the website again.
    page.__tfScrolled = true
    keepSpare(url, page)
    return { height, screens }
  } catch (err) {
    await browser.close()
    throw err
  }
}

// SECTIONS step 2: exact snapshot of only the part you picked (from y0 to y1 on the page).
export async function snapshotRange(url, y0, y1) {
  const { browser, page } = await openPage(url)
  try {
    await scrollSlowly(page, y0)
    await new Promise((r) => setTimeout(r, 900))
    const imageBase64 = await photo(page, { type: 'jpeg', quality: 85, encoding: 'base64' })
    const snapshotHtml = await takeSnapshot(page, { y0, y1 })
    return { imageBase64, mimeType: 'image/jpeg', snapshotHtml }
  } finally {
    await browser.close()
  }
}

// PAGE: the whole page, top to bottom. We scroll all the way down first, so lazy pictures
// and scroll animations load, then come back to the top and save everything.
async function snapshotWholePage(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  if (!page.__tfScrolled) { // already scrolled by "screens"? then skip the trip down
    await scrollSlowly(page, height)
    await new Promise((r) => setTimeout(r, 500))
  }
  await scrollSlowly(page, 0)
  await new Promise((r) => setTimeout(r, 900))
  const imageBase64 = await photo(page, { type: 'jpeg', quality: 85, encoding: 'base64' })
  const backdrop = await takeBackdrop(page)
  const snapshotHtml = await takeSnapshot(page)
  return { imageBase64, mimeType: 'image/jpeg', snapshotHtml, backdrop, height }
}

export async function snapshotPage(url) {
  const { browser, page } = await openPage(url)
  try { return await snapshotWholePage(page) } finally { await browser.close() }
}

// WEBSITE step 1: find the other pages of the same website (from its menu, header and footer links).
export async function findPages(url) {
  const { browser, page } = await openPage(url)
  try {
    const links = await page.evaluate(() => {
      const seen = new Map()
      for (const a of document.querySelectorAll('a[href]')) {
        let u
        try { u = new URL(a.href, location.href) } catch { continue }
        if (u.origin !== location.origin || /\.(pdf|jpg|jpeg|png|gif|svg|zip|mp4|webp)$/i.test(u.pathname)) continue
        const key = u.pathname.replace(/\/$/, '') || '/'
        const text = (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40)
        const inMenu = !!a.closest('nav, header, footer, [role=navigation]')
        const old = seen.get(key)
        if (!old || (!old.text && text) || (inMenu && !old.inMenu)) seen.set(key, { url: u.origin + u.pathname, path: key, text, inMenu })
      }
      return [...seen.values()]
    })
    const self = new URL(url).pathname.replace(/\/$/, '') || '/'
    // the page you gave first, then menu links, then the rest; at most 20
    links.sort((a, b) => (b.path === self) - (a.path === self) || b.inMenu - a.inMenu || a.path.length - b.path.length)
    if (!links.some((l) => l.path === self)) links.unshift({ url, path: self, text: 'This page', inMenu: true })
    else links[0].text = 'This page'
    return { pages: links.slice(0, 20) }
  } finally {
    await browser.close()
  }
}

// a file name for each page: / -> index.html, /about/team -> about-team.html
export function fileNameFor(path) {
  const clean = path.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()
  return (clean || 'home') + '.html' // index.html is kept for the first page you pick
}

// WEBSITE step 2: exact snapshot of every page you ticked, with links between them pointing at the
// local files, so the downloaded folder works like a small offline copy of the site.
export async function snapshotSite(urls) {
  const files = {}
  // the first page you picked becomes index.html (the "home" of the folder)
  const keyOf = (u) => new URL(u).pathname.replace(/\/$/, '') || '/'
  const localNames = Object.fromEntries(urls.map((u, i) => [keyOf(u), i === 0 ? 'index.html' : fileNameFor(keyOf(u))]))
  async function one(u) {
    const { browser, page } = await openPage(u)
    try {
      let { snapshotHtml } = await snapshotWholePage(page)
      // point links to our own files where we have that page
      snapshotHtml = snapshotHtml.replace(/href="([^"]+)"/g, (m, href) => {
        try {
          const t = new URL(href.replace(/&amp;/g, '&'), u)
          const name = t.origin === new URL(u).origin && localNames[t.pathname.replace(/\/$/, '') || '/']
          return name ? `href="./${name}${t.hash}"` : m
        } catch { return m }
      })
      files[localNames[keyOf(u)]] = snapshotHtml
    } catch (err) {
      files[localNames[keyOf(u)] + '.error.txt'] = String(err.message)
    } finally {
      await browser.close()
    }
  }
  // SPEED: save 3 pages at the same time (3 tabs), instead of one after another
  const queue = [...urls]
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()) }))
  return files
}

// BACKDROP: a photo of the first screen with all text made invisible.
// Some sites draw their 3D in places we can't copy (hidden "shadow" parts of the page).
// If the normal snapshot scores low, we put this photo behind it, so the 3D picture still shows
// while the text stays real, editable HTML on top.
async function takeBackdrop(page) {
  const h = await page.addStyleTag({ content: '*{color:transparent!important;text-shadow:none!important;-webkit-text-stroke:0!important} input::placeholder{color:transparent!important}' })
  await new Promise((r) => setTimeout(r, 150))
  const img = await photo(page, { type: 'jpeg', quality: 85, encoding: 'base64' })
  await h.evaluate((el) => el.remove())
  return img
}

export function withBackdrop(html, backdropBase64, pageBg = '#000') {
  // the photo covers the first screen; below it the page's own background colour continues
  const css = `<style id="tf-backdrop">html{background:${pageBg} url(data:image/jpeg;base64,${backdropBase64}) top center/100% auto no-repeat!important}body{background:transparent!important}</style>`
  return html.replace(/<\/head>/i, css + '</head>')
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
