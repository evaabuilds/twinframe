import { useDeferredValue, useEffect, useRef, useState } from 'react'
import './App.css'

// The Twinframe logo: two overlapping frames (the screenshot and its code twin).
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="4" y="8" width="22" height="22" rx="5" />
      <rect x="14" y="12" width="22" height="22" rx="5" />
    </svg>
  )
}

// Shows the AI's page at a real desktop size (1280px wide), then shrinks it to fit the box,
// so it looks like the original screenshot instead of a squeezed phone-size page.
function ScaledPreview({ html, src }) {
  const boxRef = useRef(null)
  const [scale, setScale] = useState(0.5)
  useEffect(() => {
    const box = boxRef.current
    const observer = new ResizeObserver(() => setScale(box.clientWidth / 1280))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="frame result" ref={boxRef}>
      {src ? (
        // LIVE: the real website through our mirror on port 5174 (a different "origin", so it still can't touch our app)
        <iframe title="Live website" src={src} sandbox="allow-scripts allow-same-origin allow-forms"
                style={{ transform: `scale(${scale})`, height: `${100 / scale}%` }} />
      ) : (
        // sandbox = a safe box: the AI's code can run, but it cannot touch our app or your data
        <iframe title="Generated page" sandbox="allow-scripts" srcDoc={html}
                style={{ transform: `scale(${scale})`, height: `${100 / scale}%` }} />
      )}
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
    <div className="frame details">
      <table><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{String(v)}</td></tr>)}</tbody></table>
      {lists.map(([k, list]) => list.length > 0 && (
        <div key={k} className="list"><h3>{k}</h3>{list.map((t, i) => <span key={i} className="chip">{t.slice(0, 60)}</span>)}</div>
      ))}
    </div>
  )
}

function App() {
  // The screenshot the user gave us, as a temporary browser URL (null = nothing yet).
  const [image, setImage] = useState(null)
  const [file, setFile] = useState(null) // the real image file, to send to the AI
  const [status, setStatus] = useState('idle') // idle | working | done | error
  const [html, setHtml] = useState('') // the code the AI wrote
  const [error, setError] = useState('')
  const [model, setModel] = useState('')
  const [scores, setScores] = useState([]) // match score after each round, e.g. [58, 71, 76]
  const [step, setStep] = useState('') // what the AI is doing right now
  const [view, setView] = useState('preview') // preview | code
  const [mode, setMode] = useState('shot') // shot | link
  const [url, setUrl] = useState('')
  const [captured, setCaptured] = useState(null) // { imageBase64, mimeType, pageInfo, facts } from a link
  const [live, setLive] = useState(null) // { url, reload } when the real site runs live in the preview
  const [toast, setToast] = useState('')
  const [screens, setScreens] = useState(null) // photos of each screen of a long page
  const [pick, setPick] = useState(null) // { from, to } = which screens you chose
  const [picking, setPicking] = useState(false) // is the section chooser open?
  const previewHtml = useDeferredValue(html)

  // The code you take away. For the live clone we add a <base> tag pointing at the real site,
  // so its pictures, fonts and scripts still load when you open the file anywhere else.
  function exportHtml() {
    if (live && captured?.url && !/<base\s/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1><base href="${captured.url}">`)
    return html
  }
  function flash(text) { setToast(text); setTimeout(() => setToast(''), 1800) }
  async function copyCode() {
    await navigator.clipboard.writeText(exportHtml())
    flash('Copied! Paste it into any .html file')
  }
  function downloadCode() {
    const blob = new Blob([exportHtml()], { type: 'text/html' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (captured ? new URL(captured.url).hostname.replace(/^www\./, '') : 'twinframe') + '.html'
    a.click()
    flash('Downloaded ' + a.download)
  }
  function openInTab() {
    const w = window.open()
    if (w) { w.document.write(exportHtml()); w.document.close() }
  }

  // SECTIONS: load a photo of every screen of the page, so you can pick a part.
  async function loadScreens() {
    setPicking(true)
    if (screens) return
    setStep('Scrolling through the whole page…')
    try {
      const data = await api('/api/screens', { url: captured.url })
      setScreens(data.screens)
    } catch (err) {
      setError(err.message)
      setPicking(false)
    }
  }
  // First click = start, second click = end. Clicking again starts a new choice.
  function choose(i) {
    if (!pick || pick.to !== null) setPick({ from: i, to: null })
    else setPick({ from: Math.min(pick.from, i), to: Math.max(pick.from, i) })
  }
  const range = pick && screens ? { from: pick.from, to: pick.to ?? pick.from } : null
  const rangeY = range ? { y0: screens[range.from].y, y1: screens[range.to].y + 800 } : null

  // Put the photos of the chosen screens one under another, as one tall picture (for the AI).
  async function stitchedPicture() {
    const list = screens.slice(range.from, Math.min(range.to, range.from + 2) + 1) // at most 3 screens, so the AI can still read it
    const imgs = await Promise.all(list.map((sc) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.src = 'data:image/jpeg;base64,' + sc.imageBase64 })))
    const canvas = document.createElement('canvas')
    canvas.width = 1280; canvas.height = 800 * imgs.length
    imgs.forEach((im, i) => canvas.getContext('2d').drawImage(im, 0, i * 800, 1280, 800))
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  }

  // Which step of the pipeline are we on? (lights up the bar under the header)
  const stage = status === 'done' ? 4 : status === 'working' ? 3 : (image || captured) ? 2 : status === 'capturing' ? 1 : 0 // while you type in the code, the preview catches up smoothly

  // Turn a picked/dropped/pasted file into something the page can show.
  function loadFile(newFile) {
    if (!newFile || !newFile.type.startsWith('image/')) return
    setImage(URL.createObjectURL(newFile))
    setFile(newFile)
    setCaptured(null)
    setLive(null)
    setStatus('idle')
    setHtml('')
    setScores([])
  }

  function clearAll() {
    setScreens(null); setPick(null); setPicking(false)
    setImage(null)
    setFile(null)
    setCaptured(null)
    setStatus('idle')
    setHtml('')
    setScores([])
  }

  // Read the file as Base64 text, because the AI API wants the image as text.
  function toBase64(f) {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1]) // drop the "data:image/png;base64," part
      reader.readAsDataURL(f)
    })
  }

  // Website link: our backend opens it in a robot browser and sends back a screenshot + facts.
  async function openLink(event) {
    event.preventDefault()
    setStatus('capturing')
    setError('')
    setHtml('')
    setScores([])
    try {
      const res = await fetch('/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setCaptured({ ...data, url: url.trim() })
      setScreens(null); setPick(null); setPicking(false)
      setLive(null)
      setFile(null)
      setImage(`data:${data.mimeType};base64,${data.imageBase64}`)
      setStatus('idle')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // Small helper: POST some JSON to our backend and get JSON back (or a clear error).
  async function api(path, payload) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    return data
  }

  // The full loop: write code -> check how close it is -> let the AI fix the differences -> keep the best.
  async function generate() {
    setLive(null)
    setStatus('working')
    setError('')
    setScores([])
    try {
      const source = captured && range
        ? { imageBase64: await stitchedPicture(), mimeType: 'image/jpeg', pageInfo: captured.pageInfo }
        : captured
        ? { imageBase64: captured.imageBase64, mimeType: captured.mimeType, pageInfo: captured.pageInfo }
        : { imageBase64: await toBase64(file), mimeType: file.type }

      setStep('Writing the first version…')
      let best = await api('/api/generate', source)
      setStep('Checking how close it looks…')
      let check = await api('/api/score', { html: best.html, ...source })
      best.score = check.score
      const history = [check.score]
      setScores([...history])
      setHtml(best.html)
      setModel(best.model)

      for (let round = 1; round <= 2; round++) {
        setStep(`Round ${round}: fixing the differences…`)
        const better = await api('/api/improve', { ...source, html: best.html, renderedBase64: check.renderedBase64 })
        setStep(`Round ${round}: checking again…`)
        const newCheck = await api('/api/score', { html: better.html, ...source })
        history.push(newCheck.score)
        setScores([...history])
        if (newCheck.score >= best.score) { // only keep it if it really got closer
          best = { ...better, score: newCheck.score }
          check = newCheck
          setHtml(best.html)
          setModel(best.model)
        }
      }
      setView('preview')
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // LIVE clone: the real website runs in the preview with its own JavaScript, so 3D, scrolling
  // and animations keep working. You can still edit its HTML in the Code tab.
  async function showLive() {
    setStatus('working')
    setError('')
    setScores([])
    try {
      setStep('Starting the live mirror…')
      const data = await api('/api/live', { url: captured.url, scrollY: rangeY?.y0 || 0 })
      setHtml(data.html)
      setLive({ url: data.liveUrl, reload: 0 })
      setModel('the real website, running live')
      setView('preview')
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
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

  // Exact snapshot: use the website's real HTML (saved by the robot), then measure how close it is.
  async function showExactSnapshot() {
    setLive(null)
    setStatus('working')
    setError('')
    setScores([])
    try {
      let snap = captured
      if (rangeY) {
        setStep(`Cutting out screens ${range.from + 1}–${range.to + 1}…`)
        snap = await api('/api/snapshot-range', { url: captured.url, ...rangeY })
      } else setStep('Loading the exact snapshot…')
      setHtml(snap.snapshotHtml)
      const check = await api('/api/score', { html: snap.snapshotHtml, imageBase64: snap.imageBase64, mimeType: snap.mimeType })
      setScores([check.score])
      setModel(range ? `the real page, screens ${range.from + 1}–${range.to + 1} (exact snapshot)` : 'the real page (exact snapshot)')
      setView('preview')
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // Ctrl+V anywhere on the page pastes a screenshot.
  useEffect(() => {
    function onPaste(event) {
      const item = [...event.clipboardData.items].find((i) => i.type.startsWith('image/'))
      if (item) loadFile(item.getAsFile())
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  return (
    <div className="app">
      <div className="grid-bg" aria-hidden="true" />
      <div className="glow glow-a" aria-hidden="true" />
      <div className="glow glow-b" aria-hidden="true" />

      <header className="topbar">
        <div className="brand">
          <Logo />
          <h1>Twin<span>frame</span></h1>
        </div>
        <p className="tagline">Screenshot in. Working code out.</p>
        <span className={live ? 'status live' : 'status'}><i /> {live ? 'LIVE MIRROR · :5174' : status === 'working' || status === 'capturing' ? 'PROCESSING' : 'SYSTEM READY'}</span>
      </header>

      <nav className="pipeline" aria-label="Progress">
        {['Source', 'Capture', 'Build', 'Edit & export'].map((name, i) => (
          <div key={name} className={stage > i ? 'step done' : stage === i ? 'step now' : 'step'}>
            <b>{String(i + 1).padStart(2, '0')}</b><span>{name}</span>
          </div>
        ))}
      </nav>

      <main className="panels">
        <section className="panel">
          <div className="panel-head">
            <span className="tag">01</span>
            <h2>Source</h2>
            <div className="tabs">
              <button className={mode === 'shot' ? 'on' : ''} onClick={() => setMode('shot')}>Screenshot</button>
              <button className={mode === 'link' ? 'on' : ''} onClick={() => setMode('link')}>Website link</button>
            </div>
          </div>
          {mode === 'link' && (
            <form className="linkbar" onSubmit={openLink}>
              <input type="url" placeholder="https://any-website.com" value={url} onChange={(e) => setUrl(e.target.value)} required />
              <button type="submit" disabled={status === 'capturing'}>{status === 'capturing' ? 'Opening…' : 'Open website'}</button>
            </form>
          )}
          {captured && (
            <div className="chips">
              {captured.facts.libraries.map((l) => <span key={l} className="chip hot">{l}</span>)}
              {captured.facts.webgl && <span className="chip hot">3D canvas</span>}
              {captured.facts.fonts.map((f) => <span key={f} className="chip">{f}</span>)}
              <button className={picking ? 'chip pickbtn on' : 'chip pickbtn'} onClick={() => (picking ? setPicking(false) : loadScreens())}>
                {picking ? '✓ Done choosing' : range ? `☰ Screens ${range.from + 1}–${range.to + 1}` : '☰ Choose sections'}
              </button>
            </div>
          )}
          {status === 'capturing' ? (
            <div className="frame empty">
              <div className="orbit fast" aria-hidden="true"><span /></div>
              <span>Opening the website in a robot browser…</span>
            </div>
          ) : picking ? (
            <div className="frame picker">
              {!screens ? (
                <div className="empty"><div className="orbit fast" aria-hidden="true"><span /></div><span>{step || 'Scrolling through the whole page…'}</span></div>
              ) : (
                <>
                  <p className="pick-help">
                    {!pick ? 'Click the FIRST screen you want…' : pick.to === null ? 'Now click the LAST screen (or the same one again).' : `Screens ${range.from + 1} to ${range.to + 1} chosen · click to choose again`}
                    {pick && <button className="linklike" onClick={() => setPick(null)}>Whole page</button>}
                  </p>
                  <div className="thumbs">
                    {screens.map((sc, i) => (
                      <button key={i} className={range && i >= range.from && i <= range.to ? 'thumb in' : 'thumb'} onClick={() => choose(i)}>
                        <img src={'data:image/jpeg;base64,' + sc.imageBase64} alt={'Screen ' + (i + 1)} />
                        <span><b>{String(i + 1).padStart(2, '0')}</b> {sc.title || 'Screen ' + (i + 1)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : image ? (
            <div className="frame shot">
              <img src={range ? 'data:image/jpeg;base64,' + screens[range.from].imageBase64 : image} alt="Your screenshot" />
              {range && <span className="rangebadge">Screens {range.from + 1}–{range.to + 1} of {screens.length}</span>}
              {status === 'working' && <div className="scan" aria-hidden="true" />}
              <button className="ghost" onClick={clearAll}>Remove</button>
              <div className="actions">
                <button className="generate ai" onClick={generate} disabled={status === 'working'}>
                  {status === 'working' ? 'Working…' : '✦ AI rebuild'}
                </button>
                {captured && (
                  <>
                    <button className="generate alt snap" onClick={showExactSnapshot} disabled={status === 'working'}>⧉ Exact snapshot</button>
                    <button className="generate alt live" onClick={showLive} disabled={status === 'working'}>▶ Live clone</button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <label
              className="frame drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                loadFile(e.dataTransfer.files[0])
              }}
            >
              <div className="drop-icon">⬡</div>
              <span className="big">Drop a screenshot here</span>
              <span className="hint">or paste with <kbd>Ctrl</kbd> + <kbd>V</kbd>, or click to choose</span>
              <input type="file" accept="image/*" onChange={(e) => loadFile(e.target.files[0])} hidden />
            </label>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="tag">02</span>
            <h2>Live preview</h2>
            {status === 'done' && (
              <div className="tabs">
                <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}>Preview</button>
                <button className={view === 'code' ? 'on' : ''} onClick={() => setView('code')}>Code</button>
                {captured && <button className={view === 'details' ? 'on' : ''} onClick={() => setView('details')}>Details</button>}
              </div>
            )}
          </div>
          {status === 'done' || (status === 'working' && html) ? (
            view === 'details' && captured ? (
              <Details facts={captured.facts} url={captured.url} />
            ) : view === 'preview' ? (
              live ? <ScaledPreview key={live.reload} src={live.url} /> : <ScaledPreview html={previewHtml} />
            ) : (
              // You can edit the AI's code here. The Preview tab shows your changes.
              <textarea className="frame code" spellCheck="false" value={html} onChange={(e) => setHtml(e.target.value)} />
            )
          ) : (
            <div className="frame empty">
              <div className={status === 'working' ? 'orbit fast' : 'orbit'} aria-hidden="true"><span /></div>
              {status === 'working' && <span>{step}</span>}
              {status === 'error' && <span className="err">Something went wrong: {error}</span>}
              {status === 'idle' && <span>Your generated page will appear here.</span>}
            </div>
          )}
          {status === 'done' && html && (
            <div className="toolbar">
              <button onClick={copyCode}>⧉ Copy code</button>
              <button onClick={downloadCode}>⬇ Download .html</button>
              <button onClick={openInTab}>↗ Open in new tab</button>
              <span className="size">{(html.length / 1024).toFixed(0)} KB · {html.split('\n').length} lines</span>
              {toast && <span className="toast">{toast}</span>}
            </div>
          )}
          {live && status === 'done' && (
            <div className="scorebar">
              <span className="score live">● LIVE</span>
              <span className="meta">The real website running inside Twinframe · scroll, hover, click · edit it in the Code tab</span>
            </div>
          )}
          {scores.length > 0 && (
            <div className="scorebar">
              <span className="score">{Math.max(...scores)}% match</span>
              <span className="trail">{scores.join('% → ')}%</span>
              {status === 'working' ? <span className="meta">{step}</span> : <span className="meta">Made by {model} · edit it in the Code tab</span>}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default App
