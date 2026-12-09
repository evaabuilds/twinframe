import { useDeferredValue, useEffect, useRef, useState } from 'react'
import './App.css'
import { downloadLivePackage } from './livePackage.js'

// The Twinframe logo: two overlapping frames (the screenshot and its code twin).
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="4" y="8" width="22" height="22" rx="5" />
      <rect x="14" y="12" width="22" height="22" rx="5" />
    </svg>
  )
}

// PROGRESS: a % bar so waiting doesn't feel endless.
// real = true progress (0 to 1) when we know it, for example "4 of 7 screens done".
// expect = how long this job usually takes (ms). When we don't know the real progress, the bar moves
// by time: fast at first, then slower and slower, so it never reaches 100% before the job is really done.
// top = the highest % the time-guess may reach (for a job with two parts, the first part stops at 40%).
function Progress({ expect = 15000, real = null, label, top = 95 }) {
  const [start] = useState(() => Date.now())
  const [now, setNow] = useState(start)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t) }, [])
  const byTime = top * (1 - Math.exp((-1.8 * (now - start)) / expect)) // about 80% when the usual time has passed
  const pct = Math.min(99, Math.floor(Math.max(byTime, real == null ? 0 : real * 100)))
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-top"><span>{label}</span><b>{pct}%</b></div>
      <div className="progress-bar"><i style={{ width: pct + '%' }} /></div>
    </div>
  )
}

// Shows a page at a real device width (1280px laptop or 390px phone), then shrinks it to fit the box.
// html = code to show (safe sandbox), src = a real address (the live mirror).
function ScaledPreview({ html, src, device }) {
  const boxRef = useRef(null)
  const base = device === 'phone' ? 390 : 1280
  const [scale, setScale] = useState(0.5)
  useEffect(() => {
    const box = boxRef.current
    const fit = () => setScale(Math.min(1, (box.clientWidth - (device === 'phone' ? 40 : 0)) / base))
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    fit()
    return () => observer.disconnect()
  }, [base, device])
  const style = { width: base, transform: `scale(${scale})`, height: `${100 / scale}%` }
  return (
    <div className={device === 'phone' ? 'frame result phone' : 'frame result'} ref={boxRef}>
      <div className="device" style={{ width: base * scale }}>
        {src ? (
          // LIVE: the real website through our mirror on port 5174 (a different "origin", so it can't touch our app)
          <iframe title="Live website" src={src} sandbox="allow-scripts allow-same-origin allow-forms" style={style} />
        ) : (
          // sandbox = a safe box: the code can run, but it cannot touch our app or your data
          <iframe title="Generated page" sandbox="allow-scripts" srcDoc={html} style={style} />
        )}
      </div>
    </div>
  )
}

// Everything the robot browser learned about the website, in one place.
function Details({ facts, url }) {
  const rows = [
    ['Website', url],
    ['Title', facts.title],
    ['Tech', facts.libraries.join(', ') || 'plain HTML/CSS/JS'],
    ['3D / canvas', facts.webgl ? `Yes, ${facts.canvasCount} canvas (WebGL)` : facts.canvasCount ? `${facts.canvasCount} small canvas` : 'No'],
    ['Videos', facts.videos || 'None'],
    ['Fonts', facts.fonts.join(', ')],
    ['Background', facts.pageBg],
  ]
  const lists = [['Headings', facts.headings], ['Menu links', facts.links], ['Buttons', facts.buttons]]
  return (
    <div className="details">
      <table><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{String(v)}</td></tr>)}</tbody></table>
      {lists.map(([k, list]) => list.length > 0 && (
        <div key={k} className="list"><h3>{k}</h3>{list.map((t, i) => <span key={i} className="chip">{t.slice(0, 60)}</span>)}</div>
      ))}
    </div>
  )
}

// A row of buttons where exactly one is "on" (like radio buttons, but prettier).
function Segmented({ options, value, onChange, small }) {
  return (
    <div className={small ? 'seg small' : 'seg'}>
      {options.map((o) => (
        <button key={o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)} disabled={o.disabled} title={o.hint} aria-pressed={value === o.id}>
          {o.label}
          {o.sub && <small>{o.sub}</small>}
        </button>
      ))}
    </div>
  )
}

const SCOPES = [
  { id: 'part', label: 'Part', sub: 'Some screens', hint: 'Only some screens of this page' },
  { id: 'page', label: 'Page', sub: 'This whole page', hint: 'This whole page, top to bottom' },
  { id: 'site', label: 'Website', sub: 'Many pages, .zip', hint: 'Many pages of the site, as a .zip' },
]
const METHODS = [
  { id: 'live', label: 'Live', sub: 'Moves like the real site', hint: 'The real site running: 3D, animations, scroll effects all move' },
  { id: 'exact', label: 'Exact', sub: 'Frozen HTML copy', hint: 'A frozen copy of the HTML: looks the same, but nothing moves' },
  { id: 'ai', label: 'AI', sub: 'New code from picture', hint: 'AI writes new, clean code from the picture' },
]

// Small helper: POST some JSON to our backend and get JSON back (or a clear error).
async function api(path, payload) {
  // SAFETY: never wait forever. If the server is stuck (or was restarted), give up after 2 minutes
  // and show an error, instead of a spinner that never ends.
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(120000) })
    .catch((err) => { throw new Error(err.name === 'TimeoutError' ? 'This took too long. Press Clone again.' : 'Could not reach the Twinframe server. Is "npm run dev" still running?') })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error)
  return data
}

// Read a file as Base64 text, because the AI API wants the image as text.
function toBase64(f) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(f)
  })
}

// THEME: only three choices. "system" follows the phone / laptop setting.
// The same key is read by a tiny script in index.html, so the page never flashes the wrong colours.
const THEME_KEY = 'tf-theme-mode'
const svg = (d) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const THEME_MODES = [
  { id: 'system', label: 'System', icon: svg(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>) },
  { id: 'light', label: 'Light', icon: svg(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>) },
  { id: 'dark', label: 'Dark', icon: svg(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />) },
]
function readThemePref() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system' } catch { return 'system' }
}

const CONTACT_EMAIL = 'evaa.builds@gmail.com'
const GITHUB_URL = 'https://github.com/evaabuilds'

function App() {
  // ----- what you gave us -----
  const [mode, setMode] = useState('link') // shot | link
  const [url, setUrl] = useState('')
  const [image, setImage] = useState(null) // picture shown on the left
  const [file, setFile] = useState(null) // an uploaded screenshot
  const [captured, setCaptured] = useState(null) // what the robot learned from the link
  const [recent, setRecent] = useState(() => JSON.parse(localStorage.getItem('tf-recent') || '[]'))
  // ----- your choices -----
  const [scope, setScope] = useState('page') // part | page | site
  const [method, setMethod] = useState('live') // live | exact | ai  (Live first: the real site, everything moves)
  const [screens, setScreens] = useState(null) // photos of each screen (for Part)
  const [screensDone, setScreensDone] = useState(false)
  const [pick, setPick] = useState(null) // { from, to } screens you chose
  const [pages, setPages] = useState(null) // pages of the website (for Website)
  const [ticked, setTicked] = useState([]) // which pages you ticked
  const [moreOpen, setMoreOpen] = useState(false)
  // ----- the result -----
  const [status, setStatus] = useState('idle') // idle | capturing | working | done | error
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  const [html, setHtml] = useState('')
  const [model, setModel] = useState('')
  const [scores, setScores] = useState([])
  const [live, setLive] = useState(null) // { url, reload }
  const [zip, setZip] = useState(null) // { name, files } after a website clone
  const [view, setView] = useState('preview') // preview | code
  // laptop | phone. On a phone screen we start in phone view, so the clone is big enough to read
  const [device, setDevice] = useState(() => (matchMedia('(max-width: 860px)').matches ? 'phone' : 'laptop'))
  const [toast, setToast] = useState('')
  const [themePref, setThemePref] = useState(readThemePref)
  // THEME: "light" / "dark" go on <html data-theme>; "system" removes it, so the CSS follows the device.
  useEffect(() => {
    const root = document.documentElement
    if (themePref === 'system') delete root.dataset.theme
    else root.dataset.theme = themePref
    try { localStorage.setItem(THEME_KEY, themePref); localStorage.removeItem('tf-theme') } catch { /* private mode: just don't save */ }
  }, [themePref])
  // PHONE: one card at a time (Source or Result), switched with the tabs under the header
  const [pane, setPane] = useState('source')
  const sitePage = useHashPage() // 'app' (the tool) or 'about' (About & Contact page)
  const previewHtml = useDeferredValue(html)
  const linkInput = useRef(null)
  const early = useRef({}) // SPEED: jobs we start in the background before you even ask

  const busy = status === 'working' || status === 'capturing'
  // how long the clone usually takes, for the % bar (Live is quick, a whole website is slow)
  const expectMs = scope === 'site' ? Math.max(1, ticked.length) * 15000
    : method === 'live' ? 2500 : method === 'ai' ? 60000 : scope === 'part' ? 8000 : 20000
  const jobKey = `${scope}-${method}-${status === 'working'}`
  const range = pick && screens ? { from: pick.from, to: pick.to ?? pick.from } : null
  const chosenY = range ? screens.slice(range.from, range.to + 1).map((sc) => sc.y) : []
  const rangeY = range ? { y0: Math.min(...chosenY), y1: Math.max(...chosenY) + 800 } : null

  function resetResult() {
    setHtml(''); setScores([]); setLive(null); setZip(null); setError(''); setView('preview')
  }
  function resetAll() {
    resetResult()
    streamId.current++; screensFor.current = null
    setImage(null); setFile(null); setCaptured(null); setScreens(null); setScreensDone(false); setPick(null); setPages(null); setTicked([])
    setMoreOpen(false); setStatus('idle')
  }
  function flash(text) { setToast(text); setTimeout(() => setToast(''), 1800) }

  // ---------- 01 SOURCE ----------
  function loadFile(newFile) {
    if (!newFile || !newFile.type.startsWith('image/')) return
    resetAll()
    setMode('shot'); setMethod('ai')
    setImage(URL.createObjectURL(newFile))
    setFile(newFile)
  }

  async function openLink(event, link = url) {
    event?.preventDefault()
    const clean = link.trim()
    resetAll()
    setUrl(clean)
    setStatus('capturing')
    try {
      const data = await api('/api/capture', { url: clean })
      setCaptured({ ...data, url: clean })
      // SPEED: while you look at the photo, quietly start "scroll all screens" and "find pages".
      // When you later click Part or Website, the answer is often already ready.
      const later = (path) => { const job = api(path, { url: clean }); job.catch(() => {}); return job }
      // Order matters: first save the whole page (it reuses the tab that just opened the site),
      // then scroll through the screens. Doing both at once made both slow.
      const page = later('/api/snapshot-page')
      early.current = { url: clean, pages: later('/api/pages'), page }
      page.finally(() => { if (early.current.url === clean) streamScreens(clean) })
      setImage(`data:${data.mimeType};base64,${data.imageBase64}`)
      setStatus('idle')
      if (method === 'ai' && mode === 'link') setMethod('live')
      // remember the last 5 links
      const next = [clean, ...recent.filter((r) => r !== clean)].slice(0, 5)
      setRecent(next)
      localStorage.setItem('tf-recent', JSON.stringify(next))
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // ---------- 02 CHOOSE ----------
  async function chooseScope(id) {
    setScope(id)
    if (id === 'part' && !screens) {
      streamScreens(captured.url)
    }
    if (id === 'site' && !pages) {
      setStep('Looking for the other pages of this website…')
      setStatus('working')
      try {
        const job = (early.current.url === captured.url && early.current.pages) || api('/api/pages', { url: captured.url })
        const found = (await job).pages
        setPages(found)
        setTicked(found.slice(0, 5).map((p) => p.url))
        setStatus('idle')
      } catch (err) { setError(err.message); setStatus('error') }
    }
  }
  // STREAM the screen photos: each one shows up the moment the robot takes it.
  const streamId = useRef(0)
  const screensFor = useRef(null)
  async function streamScreens(link) {
    if (screensFor.current === link) return // already started for this link
    screensFor.current = link
    const me = ++streamId.current // if a new link is opened, the old stream is ignored
    setScreens([]); setScreensDone(false)
    try {
      const res = await fetch('/api/screens-stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }) })
      const reader = res.body.getReader(), text = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done || me !== streamId.current) break
        buffer += text.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() // last piece may be half a line
        for (const line of lines.filter(Boolean)) {
          const msg = JSON.parse(line)
          if (msg.screen) setScreens((list) => [...(list || []), msg.screen])
          if (msg.error) setError(msg.error)
        }
      }
    } catch (err) { setError(err.message) }
    if (me === streamId.current) setScreensDone(true)
  }

  // First click = start, second click = end. Clicking again starts a new choice.
  function choose(i) {
    if (!pick || pick.to !== null) setPick({ from: i, to: null })
    else setPick({ from: Math.min(pick.from, i), to: Math.max(pick.from, i) })
  }
  function tick(u) { setTicked((t) => (t.includes(u) ? t.filter((x) => x !== u) : [...t, u])) }

  // Put the photos of the chosen screens one under another (for the AI). At most 3 screens.
  async function stitchedPicture() {
    const list = screens.slice(range.from, Math.min(range.to, range.from + 2) + 1)
    const imgs = await Promise.all(list.map((sc) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.src = 'data:image/jpeg;base64,' + sc.imageBase64 })))
    const canvas = document.createElement('canvas')
    canvas.width = 1280; canvas.height = 800 * imgs.length
    imgs.forEach((im, i) => canvas.getContext('2d').drawImage(im, 0, i * 800, 1280, 800))
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  }

  // ---------- 03 CLONE: one button, it does the right thing for your choices ----------
  async function clone() {
    resetResult()
    setStatus('working')
    setPane('result') // phone: jump to the Result tab so you see the progress
    try {
      if (!captured) await cloneWithAi()
      else if (scope === 'site') await cloneWebsite()
      else if (method === 'live') await cloneLive()
      else if (method === 'ai') await cloneWithAi()
      else await cloneExact()
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  async function cloneExact() {
    let snap
    if (scope === 'part' && rangeY) {
      setStep(`Cutting out screens ${range.from + 1}–${range.to + 1}…`)
      snap = await api('/api/snapshot-range', { url: captured.url, ...rangeY })
    } else {
      setStep('Saving the whole page…')
      // SPEED: usually this was already started in the background right after the screens finished
      const ready = early.current.url === captured.url && early.current.page
      if (ready) early.current.page = null // a saved page can be used once (edits change it)
      const fresh = () => api('/api/snapshot-page', { url: captured.url })
      // if the background job failed (for example the server restarted), simply do it again now
      snap = await (ready ? ready.catch(fresh) : fresh())
    }
    setHtml(snap.snapshotHtml)
    let score = snap.score
    if (score == null) {
      setStep('Checking how close it looks…')
      score = (await api('/api/score', { html: snap.snapshotHtml, imageBase64: snap.imageBase64, mimeType: snap.mimeType })).score
    }
    setScores([score])
    setModel(scope === 'part' && range ? `exact copy · screens ${range.from + 1}–${range.to + 1}` : 'exact copy · whole page')
  }

  async function cloneLive() {
    setStep('Starting the live mirror…')
    const data = await api('/api/live', { url: captured.url, scrollY: scope === 'part' ? rangeY?.y0 || 0 : 0 })
    setHtml(data.html)
    setLive({ url: data.liveUrl, reload: 0 })
    setModel('the real website, running live')
  }

  async function cloneWithAi() {
    const source = captured && scope === 'part' && range
      ? { imageBase64: await stitchedPicture(), mimeType: 'image/jpeg', pageInfo: captured.pageInfo }
      : captured
        ? { imageBase64: captured.imageBase64, mimeType: captured.mimeType, pageInfo: captured.pageInfo }
        : { imageBase64: await toBase64(file), mimeType: file.type }
    setStep('AI is writing the first version…')
    let best = await api('/api/generate', source)
    setStep('Checking how close it looks…')
    let check = await api('/api/score', { html: best.html, ...source })
    best.score = check.score
    const history = [check.score]
    setScores([...history]); setHtml(best.html); setModel(best.model)
    for (let round = 1; round <= 2; round++) {
      setStep(`Round ${round}: fixing the differences…`)
      const better = await api('/api/improve', { ...source, html: best.html, renderedBase64: check.renderedBase64 })
      const newCheck = await api('/api/score', { html: better.html, ...source })
      history.push(newCheck.score)
      setScores([...history])
      if (newCheck.score >= best.score) { best = { ...better, score: newCheck.score }; check = newCheck; setHtml(best.html); setModel(best.model) }
    }
  }

  async function cloneWebsite() {
    if (!ticked.length) throw new Error('Tick at least one page first')
    setStep(`Saving ${ticked.length} page${ticked.length > 1 ? 's' : ''} (about 20 seconds each)…`)
    // keep the order of the list, first ticked page becomes index.html
    const urls = pages.map((p) => p.url).filter((u) => ticked.includes(u))
    const data = await api('/api/site-zip', { urls })
    const name = new URL(captured.url).hostname.replace(/^www\./, '') + '-site.zip'
    const bytes = Uint8Array.from(atob(data.zipBase64), (c) => c.charCodeAt(0))
    const href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
    setZip({ name, href, files: data.files })
    const a = document.createElement('a'); a.href = href; a.download = name; a.click()
    setModel(`${data.files.length} pages`)
  }

  // When you edit the code in live mode, send it to the mirror (after you stop typing) and reload.
  useEffect(() => {
    if (!live || status !== 'done') return
    const timer = setTimeout(async () => {
      await api('/api/live-html', { html })
      setLive((l) => (l ? { ...l, reload: l.reload + 1 } : l))
    }, 900)
    return () => clearTimeout(timer)
  }, [html]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 04 EXPORT ----------
  // For the live clone we add a <base> tag pointing at the real site, so its files still load anywhere.
  function exportHtml() {
    if (live && captured?.url && !/<base\s/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1><base href="${captured.url}">`)
    return html
  }
  async function copyCode() { await navigator.clipboard.writeText(exportHtml()); flash('Copied! Paste it into any .html file') }
  function downloadCode() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([exportHtml()], { type: 'text/html' }))
    a.download = (captured ? new URL(captured.url).hostname.replace(/^www\./, '') : 'twinframe') + '.html'
    a.click()
    flash('Downloaded ' + a.download)
  }
  function openInTab() {
    if (live) return window.open(live.url, '_blank') // the live mirror: everything moves
    const w = window.open(); if (w) { w.document.write(exportHtml()); w.document.close() }
  }
  function livePackage() { flash('Downloaded ' + downloadLivePackage(html, captured.url) + ' · unzip, double-click start.bat') }

  // Ctrl+V anywhere on the page pastes a screenshot.
  useEffect(() => {
    function onPaste(event) {
      const item = [...event.clipboardData.items].find((i) => i.type.startsWith('image/'))
      if (item) loadFile(item.getAsFile())
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- what the screen shows ----------
  const ready = !!(image || captured)
  const cloning = status === 'working' && !step.startsWith('Scrolling through') && !step.startsWith('Looking for')
  const hasResult = status === 'done' && (html || zip)
  const cloneLabel = !captured ? 'Build with AI'
    : scope === 'site' ? `Clone ${ticked.length} page${ticked.length === 1 ? '' : 's'} (.zip)`
      : scope === 'part' && !range ? 'Pick screens first'
        : `Clone ${scope === 'part' ? `screens ${range.from + 1}–${range.to + 1}` : 'page'}`

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><Logo /><h1>Twinframe</h1></div>
        <p className="tagline">Any website in. Working code out.</p>
        <div className="topbar-end">
          <a className="toplink" href="#contact">Contact</a>
          <div className="themeswitch" role="group" aria-label="Theme">
            {THEME_MODES.map((t) => (
              <button key={t.id} className={themePref === t.id ? 'on' : ''} onClick={() => setThemePref(t.id)} aria-pressed={themePref === t.id} aria-label={t.label} title={t.label}>
                {t.icon}<span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {sitePage === 'about' ? <AboutPage /> : (<>
      {/* PHONE only (hidden by CSS on a laptop): show one card at a time */}
      <div className="panetabs" role="tablist" aria-label="View">
        <button role="tab" aria-selected={pane === 'source'} className={pane === 'source' ? 'on' : ''} onClick={() => setPane('source')}>Source</button>
        <button role="tab" aria-selected={pane === 'result'} className={pane === 'result' ? 'on' : ''} onClick={() => setPane('result')}>
          Result{(hasResult || cloning) && pane !== 'result' && <i className="dot" aria-label="has news" />}
        </button>
      </div>

      <main className="panels" data-pane={pane}>
        {/* ============ LEFT: source + choices ============ */}
        <section className="panel source-side">
          <div className={ready ? 'intro compact' : 'intro'}>
            <h2 className="headline">Turn any website into clean code.</h2>
            <p>Paste a link. Pick a part, a page or the whole site. Get code you can edit.</p>
          </div>

          {mode === 'link' ? (
            <>
              <form className="linkbar" onSubmit={openLink}>
                <input ref={linkInput} type="url" placeholder="https://any-website.com" aria-label="Website link" value={url} onChange={(e) => setUrl(e.target.value)} required />
                <button type="submit" disabled={busy}>{status === 'capturing' ? 'Opening…' : 'Open'}</button>
              </form>
              <p className="alt">
                {/* opens the file picker straight away (also works when a website is already open) */}
                or <label className="linklike" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.querySelector('input').click() } }}>
                  upload a screenshot
                  <input type="file" accept="image/*" hidden onChange={(e) => { loadFile(e.target.files[0]); e.target.value = '' }} />
                </label>
                {captured && <> · <button className="linklike" onClick={() => setMoreOpen(!moreOpen)}>{moreOpen ? 'Hide details' : 'Website details'}</button></>}
              </p>
            </>
          ) : (
            <p className="alt">or <button className="linklike" onClick={() => setMode('link')}>paste a website link</button></p>
          )}
          {mode === 'link' && !captured && recent.length > 0 && status !== 'capturing' && (
            <div className="recent">
              <span>Recent</span>
              {recent.map((r) => <button key={r} className="chip" onClick={() => openLink(null, r)}>{r.replace(/^https?:\/\/(www\.)?/, '').slice(0, 32)}</button>)}
            </div>
          )}

          <div className="stage-area">
            {/* Website details take the place of the picture, so the choices and the Clone button stay visible */}
            {moreOpen && captured && status !== 'capturing' ? (
              <div className="frame drawer">
                <div className="drawer-head"><h3>Website details</h3><button onClick={() => setMoreOpen(false)}>Close</button></div>
                <div className="chips">
                  {captured.facts.libraries.map((l) => <span key={l} className="chip hot">{l}</span>)}
                  {captured.facts.webgl && <span className="chip hot">3D canvas</span>}
                  {captured.facts.fonts.map((f) => <span key={f} className="chip">{f}</span>)}
                </div>
                <Details facts={captured.facts} url={captured.url} />
              </div>
            ) : status === 'capturing' ? (
              <div className="frame empty">
                <div className="orbit fast" aria-hidden="true"><span /></div>
                <Progress expect={5000} label="Opening the website…" />
              </div>
            ) : captured && scope === 'part' ? (
              <div className="frame picker">
                {!screens?.length ? (
                  <div className="empty"><div className="orbit fast" aria-hidden="true"><span /></div>{screensDone ? <span>{error || 'No screens found'}</span> : <Progress expect={20000} top={40} label="Scrolling the page… photos appear here one by one" />}</div>
                ) : (
                  <>
                    {!screensDone && <Progress key="screens" expect={600000} real={0.4 + (0.6 * screens.length) / (screens[screens.length - 1].total || 8)} label={`Screen ${screens.length} of about ${screens[screens.length - 1].total || '?'} ready`} />}
                    <p className="pick-help">
                      {!pick ? 'Tap the FIRST screen you want…' : pick.to === null ? 'Now tap the LAST screen (or the same one again).' : `Screens ${range.from + 1}–${range.to + 1} chosen`}
                      {pick && <button className="linklike" onClick={() => setPick(null)}>Clear</button>}
                    </p>
                    <div className="thumbs">
                      {screens.map((sc, i) => (
                        <button key={i} className={range && i >= range.from && i <= range.to ? 'thumb in' : 'thumb'} onClick={() => choose(i)}>
                          <img src={'data:image/jpeg;base64,' + sc.imageBase64} alt={'Screen ' + (i + 1)} />
                          <span><b>{String(i + 1).padStart(2, '0')}</b> {sc.title || 'Screen ' + (i + 1)}</span>
                        </button>
                      ))}
                      {!screensDone && <div className="thumb loading"><div className="orbit fast" aria-hidden="true"><span /></div><span>Next screen…</span></div>}
                    </div>
                  </>
                )}
              </div>
            ) : captured && scope === 'site' ? (
              <div className="frame sitelist">
                {!pages ? (
                  <div className="empty"><div className="orbit fast" aria-hidden="true"><span /></div>{status === 'error' ? <span className="err">{error}</span> : <Progress expect={10000} label={step} />}</div>
                ) : (
                  <>
                    <p className="pick-help">
                      Found {pages.length} page{pages.length === 1 ? '' : 's'}. Tick the ones you want, they come as one .zip.
                      <button className="linklike" onClick={() => setTicked(ticked.length === pages.length ? [] : pages.map((p) => p.url))}>
                        {ticked.length === pages.length ? 'Untick all' : 'Tick all'}
                      </button>
                    </p>
                    {pages.map((p) => (
                      <label key={p.url} className={ticked.includes(p.url) ? 'pagerow on' : 'pagerow'}>
                        <input type="checkbox" checked={ticked.includes(p.url)} onChange={() => tick(p.url)} />
                        <span className="pname">{p.text || p.path}</span>
                        <span className="ppath">{p.path}</span>
                        {p.inMenu && <span className="pmenu">menu</span>}
                      </label>
                    ))}
                  </>
                )}
              </div>
            ) : image ? (
              <div className="frame shot">
                <img src={image} alt="Your source" />
                {status === 'working' && <div className="scan" aria-hidden="true" />}
                <button className="ghost" onClick={resetAll}>Remove</button>
              </div>
            ) : mode === 'shot' ? (
              <label className="frame drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]) }}>
                <span className="big">Drop a screenshot here</span>
                <span className="hint">or paste with <kbd>Ctrl</kbd> + <kbd>V</kbd>, or tap to choose a picture</span>
                <input type="file" accept="image/*" onChange={(e) => { loadFile(e.target.files[0]); e.target.value = '' }} hidden />
              </label>
            ) : (
              <div className="frame empty welcome" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]) }}>
                {status === 'error' ? <span className="err">{error}</span> : (
                  <>
                    <span className="big">Paste any website link above</span>
                    <span className="hint">Twinframe opens it, then you choose a part, a page or the whole website. You can also drop or paste a screenshot here.</span>
                  </>
                )}
              </div>
            )}

            {captured && (
              <div>
                <p className="choice-label">What to copy</p>
                <Segmented options={SCOPES} value={scope} onChange={chooseScope} />
              </div>
            )}
            {captured && scope !== 'site' && (
              <div>
                <p className="choice-label">How</p>
                <Segmented options={METHODS} value={method} onChange={setMethod} />
              </div>
            )}
            {ready && (
              <button className="clone" onClick={clone} disabled={busy || (captured && scope === 'part' && !range) || (scope === 'site' && captured && !ticked.length)}>
                {cloning ? 'Working…' : cloneLabel}
              </button>
            )}
          </div>
        </section>

        {/* ============ RIGHT: result ============ */}
        <section className="panel result-side">
          <div className="panel-head">
            <h2>Result</h2>
            {status === 'done' && html && (
              <>
                <div className="tabs">
                  <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}>Preview</button>
                  <button className={view === 'code' ? 'on' : ''} onClick={() => setView('code')}>Code</button>
                </div>
                <div className="tabs devices">
                  <button className={device === 'laptop' ? 'on' : ''} onClick={() => setDevice('laptop')}>Laptop</button>
                  <button className={device === 'phone' ? 'on' : ''} onClick={() => setDevice('phone')}>Phone</button>
                </div>
              </>
            )}
          </div>

          {zip && status === 'done' ? (
            <div className="frame zipdone">
              <span className="big">{zip.name} downloaded</span>
              <ul>{zip.files.map((f) => <li key={f}>{f}</li>)}</ul>
              <a className="clone" href={zip.href} download={zip.name}>Download again</a>
              <span className="hint">Unzip it and open index.html. Links between the pages work offline; pictures load from the real site.</span>
            </div>
          ) : (status === 'done' || (status === 'working' && html)) && html ? (
            view === 'preview' ? (
              live ? <ScaledPreview key={live.reload + device} src={live.url} device={device} /> : <ScaledPreview key={device} html={previewHtml} device={device} />
            ) : (
              <textarea className="frame code" spellCheck="false" aria-label="Code" value={html} onChange={(e) => setHtml(e.target.value)} />
            )
          ) : (
            <div className="frame empty">
              {status === 'working' && <div className="orbit fast" aria-hidden="true"><span /></div>}
              {status === 'working' && <Progress key={jobKey} expect={expectMs} label={step} />}
              {status === 'error' && <span className="err">Something went wrong: {error}</span>}
              {(status === 'idle' || status === 'capturing') && <span>Your clone will appear here.</span>}
            </div>
          )}

          {status === 'done' && html && !zip && (
            <div className="toolbar">
              <button onClick={copyCode}>Copy code</button>
              {live ? (
                <button className="hot" onClick={livePackage} title="index.html + a tiny server, so it runs with everything moving on your PC">Download live package (.zip)</button>
              ) : (
                <button onClick={downloadCode}>Download .html</button>
              )}
              <button onClick={openInTab}>Open in new tab</button>
              <span className="size">{(html.length / 1024).toFixed(0)} KB</span>
              {toast && <span className="toast" role="status">{toast}</span>}
            </div>
          )}
          {live && status === 'done' && (
            <div className="scorebar">
              <span className="score live">Live</span>
              <span className="meta">The real website running inside Twinframe. Scroll, hover, click.</span>
            </div>
          )}
          {scores.length > 0 && !live && (
            <div className="scorebar">
              <span className="score">{Math.max(...scores)}% match</span>
              {scores.length > 1 && <span className="trail">{scores.join('% → ')}%</span>}
              <span className="meta">{status === 'working' ? step : `Made by ${model} · frozen copy, nothing moves`}</span>
              {status !== 'working' && captured && (
                <button className="makelive" onClick={() => { setMethod('live'); resetResult(); setStatus('working'); cloneLive().then(() => setStatus('done'), (err) => { setError(err.message); setStatus('error') }) }}>
                  Make it move (Live)
                </button>
              )}
            </div>
          )}
        </section>
      </main>
      </>)}

      <footer className="sitefoot">
        <span>Crafted by Eva</span>
        <nav aria-label="About">
          <a href="#about">About us</a>
          <a href="#contact">Contact us</a>
        </nav>
      </footer>
    </div>
  )
}

// ABOUT & CONTACT: a separate page (#about or #contact in the address), so the tool itself stays clean.
function AboutPage() {
  return (
    <main className="aboutpage">
      <a className="back" href="#">Back to Twinframe</a>
      <section id="about" className="panel about-card">
        <h2 className="headline">About us</h2>
        <p>
          Twinframe turns any public website, or just a screenshot of one, into code you can open, edit and keep.
          Paste a link, choose what to copy, and pick how you want it.
        </p>
        <ul className="about-points">
          <li><b>Live</b> runs the real website inside Twinframe, so 3D, animations and scroll effects keep moving.</li>
          <li><b>Exact</b> saves a frozen copy of the page&apos;s HTML that looks the same.</li>
          <li><b>AI</b> writes new, clean code from a picture of the page.</li>
        </ul>
        <p>
          You can copy only a part of a page, the whole page, or several pages of a website at once as a .zip.
          Twinframe is crafted by Eva, and its code is open on <a href={`${GITHUB_URL}/twinframe`} target="_blank" rel="noopener noreferrer">GitHub</a>.
        </p>
      </section>
      <section id="contact" className="panel about-card">
        <h2 className="headline">Contact us</h2>
        <p>
          Have an idea, found a bug, or just want to say hello? We would love to hear from you.
          Twinframe gets better with every message, and we read each one.
        </p>
        <div className="contact-links">
          <a href={`mailto:${CONTACT_EMAIL}`}><small>Email</small><span>{CONTACT_EMAIL}</span></a>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer"><small>GitHub</small><span>github.com/evaabuilds</span></a>
        </div>
      </section>
    </main>
  )
}

// Which page to show: the tool, or About & Contact. Kept in the address (#about) so Back works.
const pageFromHash = () => (location.hash === '#about' || location.hash === '#contact' ? 'about' : 'app')
function useHashPage() {
  const [page, setPage] = useState(pageFromHash)
  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash())
      // after the new page is drawn, jump to the right section (or to the top)
      requestAnimationFrame(() => {
        const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1))
        if (target) target.scrollIntoView({ block: 'start' })
        else window.scrollTo(0, 0)
      })
    }
    window.addEventListener('hashchange', onHash)
    onHash()
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return page
}

export default App
